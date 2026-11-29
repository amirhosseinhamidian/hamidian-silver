'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { readReferralQr } from '@/lib/referrals/share';

const frameInterval = 150;
const maxFrameDimension = 640;

export function ReferralQrScanner({
  origin,
  onCode,
  onError,
}: {
  origin: string;
  onCode: (code: string) => void;
  onError: (message: string) => void;
}) {
  const [state, setState] = useState<'idle' | 'requesting' | 'scanning'>('idle');
  const preview = useRef<HTMLVideoElement>(null);
  const session = useRef<AbortController | null>(null);

  function stop() {
    session.current?.abort();
    session.current = null;
    setState('idle');
  }

  useEffect(() => {
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      session.current?.abort();
    };
  }, []);

  async function start() {
    const video = preview.current;
    if (!video || session.current) return;
    onError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('دوربین در این مرورگر در دسترس نیست. کد معرفی را دستی وارد کنید.');
      return;
    }
    const controller = new AbortController();
    session.current = controller;
    const { signal } = controller;
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } },
      });
      const tracks = stream.getTracks();
      if (signal.aborted) {
        tracks.forEach((track) => track.stop());
        return;
      }
      const handleEnded = () => {
        stop();
        onError('دوربین قطع شد. دوباره تلاش کنید یا کد معرفی را دستی وارد کنید.');
      };
      let frame = 0;
      signal.addEventListener(
        'abort',
        () => {
          cancelAnimationFrame(frame);
          for (const track of tracks) {
            track.removeEventListener('ended', handleEnded);
            track.stop();
          }
          video.srcObject = null;
        },
        { once: true },
      );
      for (const track of tracks) track.addEventListener('ended', handleEnded, { once: true });
      video.srcObject = stream;
      const [{ default: decodeQR }] = await Promise.all([import('qr/decode.js'), video.play()]);
      if (signal.aborted) return;

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Missing camera canvas');
      setState('scanning');
      let lastFrame = -frameInterval;
      const scanFrame = (time: number) => {
        if (signal.aborted) return;
        frame = requestAnimationFrame(scanFrame);
        if (time - lastFrame < frameInterval || !video.videoWidth || !video.videoHeight) return;
        lastFrame = time;
        const scale = Math.min(
          1,
          maxFrameDimension / Math.max(video.videoWidth, video.videoHeight),
        );
        const width = Math.max(1, Math.round(video.videoWidth * scale));
        const height = Math.max(1, Math.round(video.videoHeight * scale));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        let value: string;
        try {
          context.drawImage(video, 0, 0, width, height);
          value = decodeQR(context.getImageData(0, 0, width, height));
        } catch {
          return;
        }
        stop();
        const code = readReferralQr(value, origin);
        if (code) onCode(code);
        else
          onError(
            'این QR مربوط به دعوت فروشگاه نیست. QR دیگری را اسکن کنید یا کد را دستی وارد کنید.',
          );
      };
      frame = requestAnimationFrame(scanFrame);
    } catch {
      if (signal.aborted) return;
      stop();
      onError('دسترسی به دوربین برقرار نشد. مجوز دوربین را بررسی کنید یا کد را دستی وارد کنید.');
    }
  }

  return (
    <div className="space-y-2">
      {state === 'idle' ? (
        <Button variant="outline" onClick={() => void start()}>
          اسکن QR دعوت
        </Button>
      ) : (
        <>
          <Button variant="outline" onClick={stop}>
            بستن دوربین
          </Button>
          <p role="status" className="text-sm">
            {state === 'requesting'
              ? 'در حال دسترسی به دوربین…'
              : 'QR دعوت را مقابل دوربین بگیرید.'}
          </p>
        </>
      )}
      <video
        ref={preview}
        hidden={state === 'idle'}
        muted
        playsInline
        aria-label="پیش‌نمایش دوربین برای اسکن دعوت"
        className="aspect-video w-full rounded-sm bg-black object-contain"
      />
    </div>
  );
}
