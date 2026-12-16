'use client';

import type { components } from '@hamidian/contracts';
import { useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/form-control';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import { FestivalThemeBrowser, type ThemeChoice } from './festival-theme-browser';
import { FestivalThemeEditor, useFestivalThemeContrast } from './festival-theme-editor';
import {
  FestivalThemePreview,
  neutralFestivalTheme,
  type FestivalTheme,
} from './festival-theme-fields';

type Template = components['schemas']['FestivalLibraryThemeDto'];
type Draft = { name: string; description: string; theme: FestivalTheme; expectedVersion?: number };
type Command = 'archive' | 'delete';
const endpoint = '/api/festival-themes';

export function FestivalThemeLibrary({ canWrite }: { canWrite: boolean }) {
  const opener = useRef<HTMLButtonElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState<Command | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const contrast = useFestivalThemeContrast(open ? (draft?.theme ?? null) : null);
  const contrastBlocked = contrast.data?.issues?.some(({ severity }) => severity === 'BLOCKER');

  function show(next: ThemeChoice, button: HTMLButtonElement) {
    opener.current = button;
    setChoice(next);
    setDraft(null);
    setConfirm(null);
    setNotice(null);
    setOpen(true);
  }

  function edit(next: Draft) {
    setDraft(next);
    setNotice(null);
    setOpen(true);
  }

  async function write(body: unknown, command?: Command) {
    if (!canWrite || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(command === 'archive' ? `${endpoint}/archive` : endpoint, {
        method: command === 'delete' ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await campaignError(response));
      if (command === 'delete') {
        setNotice({ text: 'تم حذف شد.' });
        setOpen(false);
      } else {
        const row = (await response.json()) as Template;
        setChoice({ ...row, templateVersion: row.version, templateUpdatedAt: row.updatedAt });
        setDraft(null);
        setNotice({
          text:
            command === 'archive'
              ? 'تم بایگانی شد.'
              : `نسخهٔ ${formatAdminInteger(row.version)} ذخیره شد.`,
        });
      }
      setRefresh((value) => value + 1);
    } catch (failure) {
      setNotice({
        text: failure instanceof Error ? failure.message : 'تغییرات تم ثبت نشد.',
        error: true,
      });
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || contrastBlocked) return;
    const name = draft.name.trim();
    if (!name) return setNotice({ text: 'برای تم یک نام وارد کنید.', error: true });
    void write({ ...draft, name, description: draft.description.trim() || null });
  }

  function applyCommand() {
    if (!choice || choice.preset || !confirm) return;
    const identity = { name: choice.name, expectedVersion: choice.templateVersion };
    if (confirm === 'archive') void write(identity, confirm);
    else if (choice.templateUpdatedAt)
      void write({ ...identity, expectedUpdatedAt: choice.templateUpdatedAt }, confirm);
  }

  const title =
    confirm === 'delete'
      ? 'حذف تم'
      : confirm === 'archive'
        ? 'بایگانی تم'
        : draft
          ? draft.expectedVersion
            ? 'ساخت نسخهٔ جدید'
            : 'ذخیرهٔ تم مستقل'
          : (choice?.name ?? 'تم جشنواره');
  const noticeElement = notice && (
    <Alert tone={notice.error ? 'danger' : 'success'}>{notice.text}</Alert>
  );

  return (
    <div className="space-y-4">
      {!open && noticeElement}
      <Card
        title={
          <span ref={heading} tabIndex={-1}>
            تم‌های آماده و ذخیره‌شده
          </span>
        }
        action={
          canWrite && (
            <Button
              ref={create}
              onClick={(event) => {
                opener.current = event.currentTarget;
                setChoice(null);
                edit({ name: '', description: '', theme: neutralFestivalTheme });
              }}
            >
              ساخت تم
            </Button>
          )
        }
      >
        <FestivalThemeBrowser key={refresh} manage onChoose={show} />
      </Card>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent
          title={title}
          size="lg"
          hideClose={busy}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (opener.current?.isConnected
              ? opener.current
              : (create.current ?? heading.current)
            )?.focus();
          }}
        >
          <div className="space-y-4">
            {open && noticeElement}
            {confirm && choice ? (
              <>
                <p className="text-sm [overflow-wrap:anywhere]">
                  {confirm === 'delete'
                    ? `تم «${choice.name}» و نسخه‌های آن برای همیشه حذف می‌شوند. حذف فقط برای تم بلااستفاده مجاز است.`
                    : `تم «${choice.name}» از انتخاب‌های جدید کنار می‌رود. جشنواره‌هایی که از آن استفاده کرده‌اند طرح ذخیره‌شدهٔ خود را حفظ می‌کنند.`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" loading={busy} onClick={applyCommand}>
                    {confirm === 'delete' ? 'حذف قطعی' : 'تأیید بایگانی'}
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
                    انصراف
                  </Button>
                </div>
              </>
            ) : draft ? (
              <form className="space-y-4" onSubmit={save}>
                <fieldset className="grid gap-3" disabled={busy}>
                  <label className="grid gap-1 text-sm">
                    نام تم
                    <Input
                      value={draft.name}
                      required
                      maxLength={80}
                      readOnly={draft.expectedVersion !== undefined}
                      onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    توضیحات
                    <Textarea
                      value={draft.description}
                      maxLength={240}
                      onChange={(event) =>
                        setDraft({ ...draft, description: event.currentTarget.value })
                      }
                    />
                  </label>
                  <FestivalThemeEditor
                    theme={draft.theme}
                    contrast={contrast}
                    onChange={(theme) => setDraft({ ...draft, theme })}
                    onReset={() =>
                      setDraft({ ...draft, theme: choice?.theme ?? neutralFestivalTheme })
                    }
                  />
                </fieldset>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" loading={busy} disabled={contrastBlocked}>
                    {draft.expectedVersion ? 'ذخیرهٔ نسخهٔ جدید' : 'ذخیرهٔ تم'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setDraft(null);
                      setNotice(null);
                      if (!choice) setOpen(false);
                    }}
                  >
                    انصراف
                  </Button>
                </div>
              </form>
            ) : choice ? (
              <>
                <FestivalThemePreview theme={choice.theme} name={choice.name} />
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge>
                    {choice.preset ? 'تم آماده' : `نسخهٔ ${formatAdminInteger(choice.version)}`}
                  </Badge>
                  {choice.archivedAt && <Badge>بایگانی‌شده</Badge>}
                  {choice.updatedAt && <span>ویرایش {formatAdminDateTime(choice.updatedAt)}</span>}
                </div>
                {choice.description && (
                  <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {choice.description}
                  </p>
                )}
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        edit({
                          name: `نسخهٔ ${choice.name.slice(0, 69)}`,
                          description: choice.description ?? '',
                          theme: choice.theme,
                        })
                      }
                    >
                      تکثیر تم
                    </Button>
                    {!choice.preset && !choice.archivedAt && (
                      <>
                        <Button
                          onClick={() =>
                            edit({
                              name: choice.name,
                              description: choice.description ?? '',
                              theme: choice.theme,
                              expectedVersion: choice.templateVersion,
                            })
                          }
                        >
                          ساخت نسخهٔ جدید
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => {
                            setNotice(null);
                            setConfirm('archive');
                          }}
                        >
                          بایگانی تم
                        </Button>
                      </>
                    )}
                    {!choice.preset && (
                      <Button
                        variant="danger"
                        onClick={() => {
                          setNotice(null);
                          setConfirm('delete');
                        }}
                      >
                        حذف تم
                      </Button>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
