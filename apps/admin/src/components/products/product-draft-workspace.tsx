'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import {
  draftPath,
  draftValueText,
  persistedSnapshot,
  snapshotText,
  type DraftCreationAttempt,
  type DraftPayload,
  type DraftSnapshot,
  type ProductDraftWorkspaceProps,
  type ServerProductDraft,
} from '@/lib/catalog/product-form-draft';
import {
  deleteLocalProductDraft,
  loadLocalProductDraft,
  productDraftLogoutSignal,
  saveLocalProductDraft,
} from '@/lib/catalog/product-form-draft-local';
import { ProductForm } from './product-form';

type Conflict = {
  source: 'browser' | 'server';
  version: number;
  other: DraftSnapshot;
  attempt?: DraftCreationAttempt;
  local?: DraftSnapshot;
};
type Loaded = { initial?: DraftSnapshot; attempt?: DraftCreationAttempt; generation: number };
const groups: ReadonlyArray<[keyof DraftPayload | 'images', string]> = [
  ['main', 'اطلاعات پایه'],
  ['settings', 'دسته، قالب و تنظیمات'],
  ['attributes', 'ویژگی‌های متنی'],
  ['typed', 'ویژگی‌های ساختاریافته'],
  ['gift', 'هدیه‌یاب'],
  ['variants', 'تنوع و موجودی پیشنهادی'],
  ['seo', 'سئو'],
  ['images', 'ترتیب و اطلاعات تصاویر'],
];

function section(snapshot: DraftSnapshot, group: keyof DraftPayload | 'images') {
  return group === 'images' ? snapshot.images : snapshot.payload[group];
}

function selectParts(
  local: DraftSnapshot,
  other: DraftSnapshot,
  useLocal: ReadonlySet<string>,
): DraftSnapshot {
  const payload = { ...other.payload };
  for (const [group] of groups) {
    if (group !== 'images' && useLocal.has(group))
      Object.assign(payload, { [group]: local.payload[group] });
  }
  const images = useLocal.has('images') ? local : other;
  return {
    payload,
    images: images.images,
    files: images.files,
    seoImage: useLocal.has('seo') ? local.seoImage : other.seoImage,
  };
}

export function ProductDraftWorkspace({
  draftId: routeDraftId,
  ownerId,
  remote,
  requested,
  allowStorefrontPreview,
  ...form
}: ProductDraftWorkspaceProps) {
  const router = useRouter();
  // Refreshes can supply a new candidate ID before the first save. Keep the mounted form and its upload session together.
  const [draftId] = useState(routeDraftId);
  const version = useRef(remote?.version ?? 0);
  const localToken = useRef<string | undefined>(undefined);
  const lastServerText = useRef('');
  const current = useRef<DraftSnapshot | undefined>(undefined);
  const pendingAttempt = useRef<DraftCreationAttempt | undefined>(undefined);
  const firstRenderText = useRef<string | undefined>(undefined);
  const stopped = useRef(false);
  const conflictRef = useRef<Conflict | undefined>(undefined);
  const localQueue = useRef(Promise.resolve());
  const serverQueue = useRef(Promise.resolve());
  const [loaded, setLoaded] = useState<Loaded>();
  const [conflict, setConflict] = useState<Conflict>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [change, setChange] = useState(0);
  const [online, setOnline] = useState(true);
  const [lastSaved, setLastSaved] = useState(remote?.updatedAt);
  const [saving, setSaving] = useState(false);
  const [unsynced, setUnsynced] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [hasAttempt, setHasAttempt] = useState(false);
  const [canPrepare, setCanPrepare] = useState(false);
  const [localMessage, setLocalMessage] = useState('');
  const [error, setError] = useState('');
  const [finalizedProduct, setFinalizedProduct] = useState(remote?.productId);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const raiseConflict = useCallback((next: Conflict) => {
    conflictRef.current = next;
    setConflict({ ...next, local: current.current });
    setSelected(new Set());
    setCanPrepare(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const connectivity = () => setOnline(navigator.onLine);
    const logout = () => {
      stopped.current = true;
      setUnavailable(true);
      setCanPrepare(false);
      setError('برای ادامهٔ کار دوباره وارد حساب شوید.');
    };
    const otherTabLogout = (event: StorageEvent) => {
      if (event.key === productDraftLogoutSignal) logout();
    };
    connectivity();
    window.addEventListener('online', connectivity);
    window.addEventListener('offline', connectivity);
    window.addEventListener('storage', otherTabLogout);
    window.addEventListener(productDraftLogoutSignal, logout);
    void (async () => {
      const local = await loadLocalProductDraft(ownerId, draftId).catch(() => undefined);
      if (cancelled) return;
      if (remote?.productId) {
        void deleteLocalProductDraft(ownerId, draftId).catch(() => undefined);
        setLoaded({ generation: 0 });
        return;
      }
      const server = remote ? persistedSnapshot(remote) : undefined;
      if (server) lastServerText.current = snapshotText(server);
      localToken.current = local?.token;
      pendingAttempt.current = local?.attempt;
      setHasAttempt(Boolean(local?.attempt));
      version.current = remote?.version ?? local?.version ?? 0;
      const snapshot = local?.snapshot ?? server;
      if (!snapshot && requested) {
        // The URL may have been stored before the first local write completed.
        setError(
          'پیش‌نویس از سرور یا این دستگاه بازیابی نشد. برای فرم تازه از پیوند افزودن محصول استفاده کنید.',
        );
        stopped.current = true;
        setUnavailable(true);
      }
      if (snapshot) current.current = snapshot;
      if (
        server &&
        local &&
        local.version !== remote?.version &&
        snapshotText(local.snapshot) !== lastServerText.current &&
        !local.attempt
      ) {
        raiseConflict({ source: 'server', version: remote!.version, other: server });
      }
      setLoaded({ initial: snapshot, attempt: local?.attempt, generation: 0 });
    })().catch(() => {
      if (!cancelled) {
        setError('بازیابی نسخهٔ پیش‌نویس ناموفق بود.');
        stopped.current = true;
        setUnavailable(true);
        setLoaded({ generation: 0 });
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener('online', connectivity);
      window.removeEventListener('offline', connectivity);
      window.removeEventListener('storage', otherTabLogout);
      window.removeEventListener(productDraftLogoutSignal, logout);
    };
  }, [draftId, ownerId, raiseConflict, remote, requested]);

  const recordLocation = useCallback(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('draft') === draftId) return;
    url.searchParams.set('draft', draftId);
    window.history.replaceState(window.history.state, '', url);
  }, [draftId]);

  const onChange = useCallback(
    (snapshot: DraftSnapshot) => {
      if (stopped.current) return;
      const wire = snapshotText(snapshot);
      const previous = current.current;
      current.current = snapshot;
      if (firstRenderText.current === undefined) {
        firstRenderText.current = wire;
        if (!previous) return;
      } else if (
        previous &&
        snapshotText(previous) === wire &&
        previous.files.length === snapshot.files.length
      ) {
        return;
      }
      recordLocation();
      setCanPrepare(false);
      setUnsynced(wire !== lastServerText.current);
      setChange((value) => value + 1);
    },
    [recordLocation],
  );

  const writeLocal = useCallback(
    (snapshot: DraftSnapshot) => {
      const next = localQueue.current.then(async () => {
        if (stopped.current || conflictRef.current) return;
        try {
          const result = await saveLocalProductDraft(
            ownerId,
            draftId,
            localToken.current,
            version.current,
            snapshot,
            pendingAttempt.current,
          );
          if ('conflict' in result) {
            localToken.current = result.conflict.token;
            raiseConflict({
              source: 'browser',
              version: result.conflict.version,
              other: result.conflict.snapshot,
              attempt: result.conflict.attempt,
            });
          } else {
            localToken.current = result.token;
            setLocalMessage(
              result.limited
                ? 'سقف نگهداری محلی عکس‌ها ۳۰ مگابایت است. تصاویر ذخیره‌نشده فقط تا زمان باز بودن فرم در دسترس‌اند.'
                : 'نسخهٔ محلی این دستگاه ذخیره شد.',
            );
          }
        } catch {
          setLocalMessage('ذخیرهٔ محلی در مرورگر در دسترس نیست یا فضای کافی ندارد.');
        }
      });
      localQueue.current = next;
      return next;
    },
    [draftId, ownerId, raiseConflict],
  );

  const storeServer = useCallback(
    (snapshot: DraftSnapshot, final = false) => {
      const next = serverQueue.current.then(async () => {
        if (stopped.current || conflictRef.current)
          throw new Error('ابتدا وضعیت نسخهٔ پیش‌نویس را بررسی کنید.');
        if (pendingAttempt.current && !final) return version.current;
        const wire = snapshotText(snapshot);
        if (!final && version.current && wire === lastServerText.current) {
          setCanPrepare(true);
          setUnsynced(false);
          return version.current;
        }
        if (!navigator.onLine) throw new Error('اتصال برقرار نیست. نسخهٔ محلی قابل نگهداری است.');
        setSaving(true);
        try {
          const response = await fetch(draftPath(draftId), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              schemaVersion: 1,
              expectedVersion: version.current,
              payload: snapshot.payload,
              images: snapshot.images,
              supplierDraftId: form.importDraft?.id,
              duplicateFromId: form.duplicate?.sourceId,
            }),
          }).catch(() => {
            throw new Error('ارتباط با سرور برقرار نشد. فرم در این صفحه حفظ شد.');
          });
          if (response.status === 409) {
            const latest = await fetch(draftPath(draftId), { cache: 'no-store' });
            if (latest.ok) {
              const saved = (await latest.json()) as ServerProductDraft;
              if (saved.productId) {
                setFinalizedProduct(saved.productId);
                stopped.current = true;
                await deleteLocalProductDraft(ownerId, draftId).catch(() => undefined);
              } else {
                const other = persistedSnapshot(saved);
                if (snapshotText(other) === wire) {
                  // A server save may have succeeded before its response was lost.
                  version.current = saved.version;
                  lastServerText.current = wire;
                  setLastSaved(saved.updatedAt);
                  setCanPrepare(true);
                  setUnsynced(current.current ? snapshotText(current.current) !== wire : false);
                  if (current.current) void writeLocal(current.current);
                  return saved.version;
                }
                lastServerText.current = snapshotText(other);
                raiseConflict({ source: 'server', version: saved.version, other });
              }
            }
            throw new Error('نسخهٔ پیش‌نویس تغییر کرده است. نسخه‌ها را بازبینی کنید.');
          }
          if (!response.ok) {
            const body = await response.json().catch(() => null);
            throw new Error(
              body?.error?.message ?? body?.message ?? 'ذخیرهٔ پیش‌نویس روی سرور ناموفق بود.',
            );
          }
          const saved = (await response.json()) as ServerProductDraft;
          version.current = saved.version;
          lastServerText.current = wire;
          setLastSaved(saved.updatedAt);
          setCanPrepare(true);
          setUnsynced(current.current ? snapshotText(current.current) !== wire : false);
          setError('');
          if (current.current) void writeLocal(current.current);
          return saved.version;
        } finally {
          setSaving(false);
        }
      });
      serverQueue.current = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    [draftId, form.duplicate?.sourceId, form.importDraft?.id, ownerId, raiseConflict, writeLocal],
  );

  useEffect(() => {
    if (!change || conflict) return;
    const timer = window.setTimeout(() => {
      if (current.current) void writeLocal(current.current);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [change, conflict, writeLocal]);

  useEffect(() => {
    if (!change || !online || conflict) return;
    const timer = window.setTimeout(() => {
      if (current.current)
        void storeServer(current.current).catch((cause: Error) => setError(cause.message));
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [change, online, conflict, storeServer]);

  const flush = async (snapshot: DraftSnapshot) => {
    current.current = snapshot;
    recordLocation();
    await writeLocal(snapshot);
    return storeServer(snapshot, true);
  };

  const recordAttempt = async (attempt?: DraftCreationAttempt) => {
    pendingAttempt.current = attempt;
    setHasAttempt(Boolean(attempt));
    if (current.current) await writeLocal(current.current);
  };

  function finish() {
    stopped.current = true;
    void localQueue.current
      .then(() => deleteLocalProductDraft(ownerId, draftId))
      .catch(() => undefined);
  }

  function applyConflict(useLocal: ReadonlySet<string>) {
    if (!conflict || !current.current) return;
    const snapshot = selectParts(current.current, conflict.other, useLocal);
    version.current = conflict.version;
    pendingAttempt.current = conflict.attempt;
    setHasAttempt(Boolean(conflict.attempt));
    current.current = snapshot;
    conflictRef.current = undefined;
    setConflict(undefined);
    setError('');
    firstRenderText.current = undefined;
    setLoaded((previous) => ({
      initial: snapshot,
      attempt: conflict.attempt,
      generation: (previous?.generation ?? 0) + 1,
    }));
  }

  async function remove() {
    setDeleting(true);
    setCanPrepare(false);
    await serverQueue.current;
    try {
      if (version.current) {
        const response = await fetch(`${draftPath(draftId)}?version=${version.current}`, {
          method: 'DELETE',
        });
        if (!response.ok)
          throw new Error('حذف پیش‌نویس انجام نشد. نسخهٔ آن ممکن است تغییر کرده باشد.');
      }
      finish();
      router.push('/products/drafts');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'حذف پیش‌نویس انجام نشد.');
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  }

  if (finalizedProduct) {
    return (
      <Alert tone="success" title="این پیش‌نویس به محصول تبدیل شده است">
        <ButtonLink href={`/products/${finalizedProduct}/edit`} size="sm">
          مشاهدهٔ محصول
        </ButtonLink>
      </Alert>
    );
  }
  if (!loaded)
    return (
      <p role="status" className="mt-4 text-sm">
        در حال بازیابی فرم…
      </p>
    );
  if (unavailable) {
    return (
      <Alert tone="warning">
        {error}{' '}
        <ButtonLink href="/products/new" size="sm">
          افزودن محصول
        </ButtonLink>
      </Alert>
    );
  }
  const previous = conflict?.local;
  const differences =
    conflict && previous
      ? groups.filter(
          ([key]) =>
            draftValueText(section(previous, key)) !== draftValueText(section(conflict.other, key)),
        )
      : [];
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <p role="status" className="me-auto text-sm">
          {!online
            ? 'آفلاین'
            : saving
              ? 'در حال ذخیرهٔ موقت…'
              : lastSaved
                ? `آخرین ذخیرهٔ سروری ${new Date(lastSaved).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}`
                : 'ذخیرهٔ موقت با اولین تغییر فرم آغاز می‌شود.'}
          {unsynced && !saving ? ' · تغییرات در انتظار ذخیرهٔ سروری' : ''}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!change || saving || !!conflict || hasAttempt}
          onClick={() => {
            if (current.current)
              void writeLocal(current.current)
                .then(() => current.current && storeServer(current.current))
                .catch((cause: Error) => setError(cause.message));
          }}
        >
          ذخیرهٔ موقت
        </Button>
        {change || requested ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={saving || hasAttempt}
            onClick={() => setDeleteOpen(true)}
          >
            حذف پیش‌نویس
          </Button>
        ) : null}
      </div>
      {localMessage ? (
        <p role="status" className="mt-2 text-sm">
          {localMessage}
        </p>
      ) : null}
      {error ? (
        <Alert tone="warning" className="mt-3">
          {error}
        </Alert>
      ) : null}
      <ProductForm
        key={loaded.generation}
        {...form}
        allowStorefrontPreview={allowStorefrontPreview}
        draftEditor={{
          id: draftId,
          initial: loaded.initial,
          attempt: loaded.attempt,
          canPrepare: canPrepare && !conflict && online,
          onChange,
          flush,
          previewVersion:
            allowStorefrontPreview && online && !conflict && !hasAttempt
              ? async (snapshot, signal) => {
                  signal.throwIfAborted();
                  recordLocation();
                  await writeLocal(snapshot);
                  signal.throwIfAborted();
                  return storeServer(snapshot);
                }
              : undefined,
          recordAttempt,
          finish,
        }}
      />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent
          title="حذف پیش‌نویس؟"
          description="پس از حذف، فرم و تصاویر موقت آن دیگر قابل بازیابی نیستند."
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setDeleteOpen(false)}
              >
                انصراف
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={deleting}
                onClick={() => void remove()}
              >
                حذف پیش‌نویس
              </Button>
            </>
          }
        />
      </Dialog>
      <Dialog open={!!conflict}>
        <DialogContent
          title="نسخه‌های پیش‌نویس متفاوت‌اند"
          size="lg"
          hideClose
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          description={`نسخهٔ ${formatAdminInteger(conflict?.version ?? 0)} در ${conflict?.source === 'server' ? 'سرور' : 'تب دیگر'} در دسترس است. برای بخش‌های انتخاب‌شده، اطلاعات همین فرم اعمال می‌شود.`}
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => applyConflict(new Set())}>
                بارگذاری نسخهٔ جدید
              </Button>
              <Button type="button" onClick={() => applyConflict(selected)}>
                اعمال انتخاب‌ها
              </Button>
            </>
          }
        >
          {conflict && previous
            ? differences.map(([group, label]) => (
                <div key={group} className="space-y-2 py-2">
                  <Checkbox
                    id={`draft-conflict-${group}`}
                    label={`حفظ ${label} همین فرم`}
                    checked={selected.has(group)}
                    disabled={!!conflict.attempt}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setSelected((value) => {
                        const next = new Set(value);
                        if (checked) next.add(group);
                        else next.delete(group);
                        return next;
                      });
                    }}
                  />
                  <details className="text-sm">
                    <summary className="cursor-pointer">مقایسهٔ {label}</summary>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <p>همین فرم</p>
                        <pre className="whitespace-pre-wrap break-all">
                          {JSON.stringify(section(previous, group), null, 2)}
                        </pre>
                      </div>
                      <div>
                        <p>نسخهٔ جدید</p>
                        <pre className="whitespace-pre-wrap break-all">
                          {JSON.stringify(section(conflict.other, group), null, 2)}
                        </pre>
                      </div>
                    </div>
                  </details>
                </div>
              ))
            : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
