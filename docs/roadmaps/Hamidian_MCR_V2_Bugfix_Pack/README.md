# Hamidian MCR V2 — بسته اجرای اصلاحات ثبت‌شده

نسخه بسته: 1.0 (2026-12-27)

این بسته برای تحویل به Codex در پروژه موجود hamidian-silver آماده شده است. شامل فایل مرجع شواهد و رودمپ قبلی، بدون تغییر محتوای آن‌ها، به‌علاوه ردیاب اجرای ده تسک و پرامپت شروع است.

## فایل‌ها

- `MCR_V2_QA_Bug_Log.md` — آخرین نسخه موجود گزارش (Library version 14)
- `Hamidian_MCR_V2_Bugfix_Execution_Roadmap_FA.md` — دستورالعمل تفصیلی و معیارهای پذیرش
- `MCR_V2_BUGFIX_TASK_TRACKER_FA.md` — وضعیت اولیه اجرا؛ Codex آن را به‌روز کند
- `CODEX_START_PROMPT_FA.md` — متن آغاز نشست Codex
- `README.md` — راهنمای ورود بسته

## قرار دادن در مخزن محلی

ZIP را در پوشه Downloads ذخیره کن و در ریشه مخزن واقعی اجرا کن:

```bash
cd "$(git rev-parse --show-toplevel)"
mkdir -p docs/roadmaps
unzip -n "$HOME/Downloads/Hamidian_MCR_V2_Bugfix_Pack_v1.0.zip" -d docs/roadmaps
ls -la docs/roadmaps/Hamidian_MCR_V2_Bugfix_Pack
```

گزینه -n فایل‌های از قبل موجود را بازنویسی نمی‌کند. اگر این مسیر قبلاً وجود دارد، قبل از استفاده نسخه‌ها را مقایسه کن و به‌صورت خودکار overwrite نکن.

سپس محتوای CODEX_START_PROMPT_FA.md را در گفت‌وگوی Codex مربوط به شاخه فعلی ارسال کن.

این بسته AGENTS.md را تغییر نمی‌دهد، کدی را اصلاح نکرده و مجوز انتشار واقعی نیست. تکمیل جزئیات و اجرای اصلاحات بر عهده Codex در مخزن واقعی است. سناریوهای تست دستی بعد از گیت FIX-07 ادامه خواهند یافت.
