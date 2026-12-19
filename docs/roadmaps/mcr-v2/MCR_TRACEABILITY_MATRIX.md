# MCR v2 — ماتریس ردیابی تکمیلی
نسخه ۰٫۹-R1 با شواهد HEAD | ۱۴ دسامبر ۲۰۲۶
## وضعیت منبع و اعتبار سند

- مرجع: گفتگوی تحلیل و طراحی «Marketing, Campaign & Festival v2» در پروژه gallery hamidian، ۱۳–۱۴ دسامبر ۲۰۲۶؛ خلاصه بازیابی‌شده مراحل ۱ تا ۱۶ و تصمیم‌های بعدی در همان گفتگو؛ سند موجود `Hamidian_MCR_v2_Roadmap_Draft_FA.md` نسخه ۰٫۹؛ و یافته‌های ممیزی استاتیک گفتگو روی `seo-fix@a7f94388ce0306cee56cd1fe758cda7474332b99`.
- مدیر پروژه در ۲۰۲۶-۱۲-۱۴ رجیستری بازسازی‌شدهٔ `MCR-RS` را به‌عنوان مبنای رسمی دامنه، توسعه و پذیرش محتوایی تصویب کرد. متن فردی شناسه‌های تاریخی در دسترس نیست. [ثبت تصمیم](../../execution/DECISIONS.md#مبنای-مصوب-پذیرش-mcr-v2)
- بازه‌های تاریخی فقط به‌صورت گروهی قابل انتساب‌اند؛ اتصال یک بند بازسازی‌شده به شماره تاریخی خاص بدون شاهد ممنوع است. تعداد بندهای بازسازی‌شده معیار درصد پذیرش ۴۲۴ شناسه نیست.
- هر متن اصلی که بعداً بازیابی شود با مأخذ آن در موجودی تاریخی ثبت می‌شود. تغییر دامنه یا معیار مصوب نیازمند تصمیم مدیر پروژه است.
- بخش ۲ شواهد ممیزی قبلی را حفظ می‌کند. شاهد کد تمام ردیف‌های بخش ۱ به HEAD همین ممیزی تعلق دارد. نتایج اجرای آزمون‌های نمونه در گزارش MCR-T02 ثبت شده‌اند.

**وضعیت** ممیزی HEAD برای هر ۱۴۲ بند معنایی تکمیل شده است. موجودی ۴۲۴ شناسهٔ تاریخی در بخش ۴ حفظ شده و متن فردی آن‌ها در دسترس نیست. رجیستری و ممیزی `MCR-T02` در ۲۰۲۶-۱۲-۱۴ به تأیید مدیر پروژه رسیدند. [گزارش MCR-T02](../../execution/reports/MCR-T02.md)
## ۱. نگاشت معنایی (قابل استفاده برای ادامه ممیزی)
SHA مشترک تمام شواهد این بخش `b53de8c446bd5cf02fa3b02a4b60d673e20a74bc` است. نگاشت تسک بر اساس رودمپ ۰٫۹-R1 است و معیارهای پذیرش کامل هر تسک در بخش ۳ آمده‌اند. ستون آخر سناریوی لازم برای همان بند را ثبت می‌کند. نتیجهٔ اجرای آزمون‌های هدفمند در [گزارش MCR-T02](../../execution/reports/MCR-T02.md) ثبت شده است.

| وضعیت کد | تعداد | معنا |
| --- | ---: | --- |
| IMPLEMENTED | 17 | رفتار بند در مسیر فعلی شاهد مستقیم دارد. پذیرش نسخه به گیت همان تسک وابسته است. |
| PARTIAL | 78 | بخشی از رفتار جاری پوشش دارد و قسمت باز در ردیف آمده است. |
| CONFLICT | 21 | رفتار جاری یا قرارداد مصوب قبلی با هدف بازسازی‌شده تفاوت صریح دارد. |
| MISSING | 6 | مسیر مورد انتظار پس از بررسی نقطهٔ ورود و قرارداد دامنه پیدا نشد. |
| UI-REFINE | 12 | اجزای فعلی وجود دارند و گردش کار یا چیدمان نیاز به تطبیق دارد. |
| VERIFY | 8 | نتیجه به شاهد رفتاری، دادهٔ نماینده یا تصمیم تکمیلی وابسته است. |
### مرحله 01 — معماری مفهومی
بازه تاریخی گروهی: 001–030
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS01-01 | سه نقش مستقل ولی قابل اتصال: جشنواره برای تجربه و نمایش، کمپین فروش تنها مرجع تخفیف و کمپین بازاریابی برای تبلیغ و انتساب. | MCR-T04, MCR-T06 | D-S01 | CONFLICT | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [روابط بازاریابی، 1969](../../../apps/api/prisma/schema.prisma#L1969) · [محدودیت نوع لندینگ، 902](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L902) | نوع و هدف مدیریتی جدا هستند، اما Promotion روی رکورد جشنواره نیز قرار می‌گیرد و تخفیف فقط به نقش فروش محدود نیست. | قرارداد نوع و مالک تخفیف با جشنواره و بازاریابی مرتبط. |
| MCR-RS01-02 | جشنواره بدون تخفیف معتبر است؛ یک جشنواره می‌تواند چند کمپین فروش مرتبط داشته باشد. | MCR-T04, MCR-T26 | D-S01 | PARTIAL | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [بررسی بودجه، 54](../../../apps/api/src/modules/campaigns/campaign-operations.ts#L54) · [اعتبارسنجی انتشار، 711](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L711) | انتشار جشنوارهٔ عمومی به Promotion اجباری نیست. رابطهٔ جشنواره با چند رکورد فروش در مدل وجود ندارد. | جشنوارهٔ بی‌تخفیف و اتصال هم‌زمان چند پیشنهاد. |
| MCR-RS01-03 | ساخت یا انتخاب فعالیت مرتبط در همان گردش کار؛ بازاریابی مستقل یا متصل به جشنواره یا کمپین فروش. | MCR-T04, MCR-T14, MCR-T26 | D-S01 | PARTIAL | [روابط بازاریابی، 1969](../../../apps/api/prisma/schema.prisma#L1969) · [مقصد و ارتباط، 48](../../../apps/api/src/modules/campaigns/marketing-campaign.ts#L48) · [ایجاد فعالیت، 168](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L168>) | بازاریابی به فروش یا جشنواره وصل می‌شود. فرم ساخت فعالیت از همان گردش برای همهٔ رابطه‌ها یکپارچه نیست. | ایجاد و انتخاب از داخل ویزارد، سپس قطع رابطه با حفظ سابقه. |
| MCR-RS01-04 | لینک ردیابی مستقل و قابل ساخت از زمینه هر فعالیت؛ روابط و وضعیت فعالیت‌های مرتبط قابل مشاهده باشند. | MCR-T06, MCR-T15 | D-S01 | PARTIAL | [ساخت و اعتبارسنجی UTM، 49](../../../apps/api/src/modules/growth-attribution/campaign-links.service.ts#L49) · [فرم لینک، 72](../../../apps/admin/src/components/site-settings/campaign-link-builder.tsx#L72) · [مسیر Admin، 141](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L141>) | ساخت لینک مستقل و ارسال زمینه از بعضی فعالیت‌ها موجود است. پوشش فعالیت جشنواره و نمایش وضعیت تمام روابط ناقص است. | ساخت لینک مستقل و از هر سه نوع و مشاهدهٔ وضعیت مقصد. |
| MCR-RS01-05 | تاریخ فعالیت‌ها مستقل در محدوده قرارداد؛ ناسازگاری زمان هشدار دارد. پایان و توقف جشنواره مرتبط طبق مرحله ۱۲ هماهنگ؛ فعالیت مستقل دست‌نخورده. | MCR-T16, MCR-T17 | D-S01 | PARTIAL | [مقصد و ارتباط، 48](../../../apps/api/src/modules/campaigns/marketing-campaign.ts#L48) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [گذار زمان‌بندی، 449](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L449) | تاریخ‌ها جدا هستند. گذار تراکنشی روی یک رکورد انجام می‌شود و اثر علّی روی فعالیت مرتبط یا هشدار ناسازگاری زمان ثبت نمی‌شود. | پایان و توقف مرتبط، استقلال فعالیت نامرتبط و هشدار بازه. |
| MCR-RS01-06 | مدل و زیرساخت مشترک حفظ شود؛ هیچ موجودیت برنامه بازاریابی اضافه یا موتور موازی لازم نیست؛ حفظ سوابق و شناسه‌ها. | MCR-T04, MCR-T05, MCR-T06 | D-S01 | PARTIAL | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) · [مدل Quote، 2167](../../../apps/api/prisma/schema.prisma#L2167) | Campaign، Revision و Quote مشترک‌اند. حفظ شناسه و سوابق در مهاجرت ارتباط‌های تازه به شاهد نصب و ارتقا نیاز دارد. | بازیابی کپی مجاز و تطبیق شناسه، URL، Quote و Revision. |

### مرحله 02 — سایدبار و معماری دسترسی
بازه تاریخی گروهی: 031–042
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS02-01 | شش ورودی زیر بازاریابی و کمپین‌ها: نمای کلی، جشنواره‌ها، کمپین‌های فروش، کمپین‌های بازاریابی، لینک‌های ردیابی و گزارش‌ها. | MCR-T19 | D-S02 | MISSING | [سایدبار، 473](../../../apps/admin/src/lib/navigation/admin-navigation.ts#L473) · [مسیر Admin، 141](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L141>) | گروه سایدبار دو ورودی کمپین و رشد دارد. چهار ورودی تفکیک‌شدهٔ دیگر در همین گروه وجود ندارند. | شش مقصد مستقیم، مجوز هر مقصد و حفظ لینک قدیمی. |
| MCR-RS02-02 | ناوبری تکراری بالای صفحه حذف؛ تب‌های محلی و Breadcrumb حفظ؛ سایدبار والد فعال بماند. | MCR-T19 | D-S02 | UI-REFINE | [سایدبار، 473](../../../apps/admin/src/lib/navigation/admin-navigation.ts#L473) · [مسیر Admin، 141](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L141>) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) | ناوبری در سایدبار و مسیر مشترک با View/Step وجود دارد. حذف ناوبری تکراری و الگوی تب محلی و Breadcrumb یکدست نشده‌اند. | مسیر برگشت، والد فعال و بررسی کیبورد در عرض‌های مصوب. |
| MCR-RS02-03 | کتابخانه تم در بخش جشنواره و در ویزارد قابل دسترسی باشد؛ ورودی مستقل اضافی در سایدبار ایجاد نشود. | MCR-T19, MCR-T25, MCR-T28 | D-S02 | IMPLEMENTED | [سایدبار، 473](../../../apps/admin/src/lib/navigation/admin-navigation.ts#L473) · [طراح Admin، 214](../../../apps/admin/src/components/campaigns/festival-designer.tsx#L214) · [کتابخانهٔ تم Admin، 141](../../../apps/admin/src/components/campaigns/festival-theme-library.tsx#L141) | کتابخانه از گردش تم جشنواره و نشانی تم‌ها قابل دسترسی است و ورودی مستقل سایدبار بازاریابی ندارد. | باز کردن کتابخانه از جشنواره و ویزارد با نقش مجاز. |
| MCR-RS02-04 | تقویم خلاصه در نمای کلی و نمای کامل تقویم در دسترس باشد. | MCR-T21 | D-S02 | PARTIAL | [تقویم Admin، 566](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L566>) · [مسیر Admin، 141](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L141>) | کارت تقویم فعلی فهرست زمان‌دار است. شبکهٔ هفته/ماه و تفکیک نمای خلاصه و کامل دیده نشد. | تقویم خلاصه، هفته/ماه کامل و پیوند به فعالیت. |
| MCR-RS02-05 | مدیریت و مرکز عملیات هر فعالیت جدا و نمای کلی تجمیعی؛ ایجاد فعالیت از نمای کلی، بخش مربوط و زمینه فعالیت. | MCR-T20, MCR-T37 | D-S02 | PARTIAL | [ایجاد فعالیت، 168](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L168>) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) | نقاط ساخت بر حسب View و مرکز عملیات موجودند. نمای تجمیعی و ساخت در زمینهٔ همهٔ فعالیت‌ها کامل نیست. | ورود مستقیم و ساخت از نمای کلی، فهرست و زمینه. |
| MCR-RS02-06 | گزارش اختصاصی هر فعالیت و گزارش کلی مقایسه‌ای از مسیر مناسب در دسترس باشد. | MCR-T19, MCR-T40 | D-S02 | PARTIAL | [نمای گزارش Growth، 160](../../../apps/admin/src/components/growth/growth-campaign-performance-view.tsx#L160) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [سایدبار، 473](../../../apps/admin/src/lib/navigation/admin-navigation.ts#L473) | گزارش فروش و جشنواره مسیر اختصاصی دارند. نمای مقایسهٔ فعالیت‌ها با جامعه و بازهٔ یکسان احراز نشد. | گزارش هر نوع و مقایسهٔ دو دوره با دسترسی معتبر. |

### مرحله 03 — نمای کلی بازاریابی
بازه تاریخی گروهی: 043–057
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS03-01 | KPIهای ضروری ثابت؛ قابلیت شخصی‌سازی داشبورد در این نسخه لازم نیست. | MCR-T21 | D-S03 | PARTIAL | [داشبورد شاخص‌ها، 226](../../../apps/admin/src/components/growth/growth-dashboard-view.tsx#L226) · [تقویم Admin، 566](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L566>) | KPIهای ثابت در داشبورد Growth وجود دارند. نمای کلی کمپین فعلی فهرست است و KPIهای عملیاتی یکجا نیستند. | KPI ثابت همان جامعه، Drill-down و حالت خالی. |
| MCR-RS03-02 | بازه پیش‌فرض ۳۰ روز، بازه‌های آماده و دلخواه. | MCR-T21 | D-S03 | PARTIAL | [پیش‌فرض تاریخ گزارش، 27](../../../apps/admin/src/lib/growth/growth-report.ts#L27) · [بازهٔ گزارش، 17](../../../apps/admin/src/components/growth/campaign-report-period.tsx#L17) · [تقویم Admin، 566](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L566>) | گزارش Growth بازهٔ پیش‌فرض ۳۰ روز و ورودی تاریخ دارد. بازه‌های آماده در نمای کلی بازاریابی فعلی احراز نشدند. | پیش‌فرض ۳۰ روز، انتخاب آماده/دلخواه و مرز تهران. |
| MCR-RS03-03 | فهرست مشترک فعالیت‌ها با نوع، وضعیت و پیوند فعالیت‌های مرتبط. | MCR-T21 | D-S03 | PARTIAL | [فهرست کمپین، 552](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L552>) · [روابط بازاریابی، 1969](../../../apps/api/prisma/schema.prisma#L1969) | فهرست مشترک نوع و وضعیت دارد. پیوند و وضعیت فعالیت‌های مرتبط در هر ردیف کامل نیست. | فهرست با دو رابطهٔ معتبر و حالت مقصد بایگانی‌شده. |
| MCR-RS03-04 | هشدارهای اولویت‌دار، قابل اقدام و پیوند به محل رفع مشکل. | MCR-T21, MCR-T38 | D-S03 | PARTIAL | [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [کسری موجودی، 245](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L245) · [تقویم Admin، 566](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L566>) | هشدارهای کسری و بودجه در عملیات موجودند. اولویت و مسیر اقدام در نمای کلی مشترک پوشش کامل ندارد. | هشدارهای مرتب، لینک به علت و وضعیت بازیابی. |
| MCR-RS03-05 | تقویم هفتگی/ماهانه با فیلتر فعالیت‌ها، روند فروش، تخفیف و تبلیغات و فعالیت‌های اخیراً پایان‌یافته. | MCR-T21 | D-S03 | UI-REFINE | [تقویم Admin، 566](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L566>) · [داشبورد شاخص‌ها، 226](../../../apps/admin/src/components/growth/growth-dashboard-view.tsx#L226) | فهرست زمانی کمپین و روندهای Growth جدا هستند. تقویم هفته/ماه و پایان‌یافته‌های اخیر در یک نما موجود نیستند. | تغییر نما، فیلتر نوع و روند با تاریخ و منبع مشترک. |
| MCR-RS03-06 | تفاوت داده ناموجود با صفر؛ استفاده از گزارش موجود و عدم جمع مضاعف. | MCR-T21, MCR-T39 | D-S03 | PARTIAL | [نمای گزارش Growth، 160](../../../apps/admin/src/components/growth/growth-campaign-performance-view.tsx#L160) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) | رندر گزارش موجود است، اما تخصیص مبلغ سفارش چندقلمی و تمایز دادهٔ ناموجود در تمام KPIها هنوز به تطبیق نیاز دارد. | نمونهٔ صفر، ناموجود و دسته‌های هم‌پوشان بدون جمع مضاعف. |

### مرحله 04 — مدیریت کمپین فروش
بازه تاریخی گروهی: 058–135
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS04-01 | ویزارد شش‌مرحله‌ای، ساده، قابل بازگشت، ذخیره پیش‌نویس و ادامه؛ انتخاب همه محصولات پیش‌فرض نباشد. | MCR-T22 | D-S04 | UI-REFINE | [ایجاد فعالیت، 168](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L168>) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) · [ویرایش فروش، 25](../../../apps/admin/src/components/campaigns/campaign-sales-panel.tsx#L25) | جریان فروش از فرم و تب استفاده می‌کند. ترتیب شش‌مرحله‌ای، ذخیرهٔ میانی و انتخاب صریح همه یکجا وجود ندارد. | ساخت، خروج، ادامه و عدم انتخاب خودکار همه. |
| MCR-RS04-02 | انتخاب همه به‌صورت صریح، دستی یا دسته؛ ثابت یا پویا؛ محصول جدید در قواعد قیمت اختصاصی نیاز به تعیین قیمت دارد. | MCR-T08, MCR-T22 | D-S04 | PARTIAL | [انتخابگر محصول، 91](../../../apps/admin/src/components/campaigns/campaign-product-search.tsx#L91) · [دامنهٔ انتخاب، 95](../../../apps/api/src/modules/campaigns/campaign-selection.ts#L95) · [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) | انتخاب دستی و دسته و دامنهٔ عمومی موجودند. مدل قیمت ویژه و تعیین قیمت برای محصول تازه وجود ندارد. | دامنهٔ ثابت/پویا با محصول و واریانت تازه. |
| MCR-RS04-03 | انتخابگر تصویری، جست‌وجو، فیلتر و صفحه‌بندی سرور، انتخاب گروهی، حفظ انتخاب؛ حذف سقف ۵۰ غیرضروری بدون حذف محدودیت منطقی درخواست. | MCR-T22 | D-S04 | PARTIAL | [انتخابگر محصول، 91](../../../apps/admin/src/components/campaigns/campaign-product-search.tsx#L91) · [DTO فهرست، 250](../../../apps/api/src/modules/campaigns/dto/campaign.dto.ts#L250) | جست‌وجو، فیلتر و صفحه‌بندی انتخابگر موجود است. مقدار پیش‌فرض max برابر ۵۰ است. | بیش از ۵۰ انتخاب با حفظ انتخاب بین صفحات و محدودیت درخواست. |
| MCR-RS04-04 | حفظ درصد، مبلغ ثابت، حداقل خرید، ترکیبی و ارسال رایگان؛ قیمت فروش ویژه نوع مستقل، نه مبلغ تخفیف ثابت. | MCR-T07, MCR-T23 | D-S04 | PARTIAL | [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) · [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) | انواع تخفیف جاری وجود دارند. نوع مستقل قیمت نهایی ویژه در موتور و DTO تعریف نشده است. | اعتبارسنجی هر نوع در DTO، Quote و نمایش عمومی. |
| MCR-RS04-05 | قیمت پایه اصلی، قیمت فروش عادی، قیمت پیشنهادی کمپین و درصد بر مبنای پایه به‌وضوح نمایش داده شوند. | MCR-T07, MCR-T08, MCR-T23 | D-S04 | CONFLICT | [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) · [پیش‌نمایش قیمت، 75](../../../apps/admin/src/components/campaigns/campaign-product-price-preview.tsx#L75) · [اعتبارسنجی قیمت کاتالوگ، 119](../../../apps/api/src/modules/catalog/catalog-publication.ts#L119) | محاسبه روی قیمت فروش جاری است. پایهٔ معتبر هدف برای قیمت و درصد جدا تعریف نشده است. | تطبیق چهار مقدار در کارت، واریانت و Quote طبق تصمیم T03. |
| MCR-RS04-06 | قیمت پیش‌فرض و واریانت مستقل؛ تک‌واریانت یک ورودی مشترک، چندواریانت قیمت پیش‌فرض و هر واریانت جدا. | MCR-T08, MCR-T23 | D-S04 | PARTIAL | [قیمت واریانت، 526](../../../apps/api/src/modules/catalog/catalog-variants.service.ts#L526) · [پیش‌نمایش قیمت، 75](../../../apps/admin/src/components/campaigns/campaign-product-price-preview.tsx#L75) | کاتالوگ قیمت محصول و واریانت را نگه می‌دارد. فرم کمپین هنوز ورودی ویژهٔ مستقل و قرارداد تک‌واریانت ندارد. | همگامی تک‌واریانت و استقلال پیش‌فرض چندواریانت در فرم و API. |
| MCR-RS04-07 | در قیمت اختصاصی همه واریانت‌های مشمول قیمت معتبر یا خروج صریح داشته باشند؛ نبود مقدار مانع انتشار باشد. | MCR-T08, MCR-T23 | D-S04 | MISSING | [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) · [اعتبارسنجی انتشار، 711](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L711) | نوع قیمت ویژه و جدول قیمت یا خروج واریانت از آن در گیت انتشار وجود ندارد. | انتشار با یک واریانت مشمولِ بدون قیمت یا خروج صریح رد شود. |
| MCR-RS04-08 | قیمت ویژه مثبت و حداکثر قیمت فروش عادی؛ مساوی مجاز اما بدون مصرف سهمیه/بودجه؛ تغییر قیمت پایه موجب اعتبارسنجی مجدد و کنار گذاشتن پیشنهاد نامعتبر با هشدار. | MCR-T07, MCR-T08 | D-S04 | MISSING | [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) · [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) · [طرح سهمیه، 192](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L192) | مسیر قیمت ویژه برای مثبت بودن، برابری و قطع مصرف پس از تغییر مبنا تعریف نشده است. | قیمت صفر، مساوی، گران‌تر و تغییر هم‌زمان قیمت مادر. |
| MCR-RS04-09 | اعمال گروهی درصد یا مبلغ و اصلاح دستی؛ پیش‌نمایش بلافاصله و بازبینی پیش از انتشار. | MCR-T23 | D-S04 | PARTIAL | [فرم فروش، 75](../../../apps/admin/src/components/campaigns/campaign-promotion-editor.tsx#L75) · [پیش‌نمایش قیمت، 75](../../../apps/admin/src/components/campaigns/campaign-product-price-preview.tsx#L75) | ویرایش نرخ و پیش‌نمایش موجودند. اعمال انبوه مبلغ/درصد و بازبینی قیمت ویژه برای واریانت‌ها کامل نیست. | اعمال گروهی، استثنای دستی و بازبینی قبل از انتشار. |
| MCR-RS04-10 | بودجه کل تخفیف، سقف هر سفارش و درصد اختیاری با کنترل‌های ایمنی؛ اگر قیمت ویژه کامل قابل اعمال نیست تخفیف جزئی خلاف وعده به واحد اعمال نشود و مشتری آگاه شود. | MCR-T08, MCR-T23 | D-S04 | PARTIAL | [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) · [بررسی بودجه، 54](../../../apps/api/src/modules/campaigns/campaign-operations.ts#L54) | سقف بودجه و سفارش موجود است و موتور مبلغ را تا سقف کاهش می‌دهد. استثنای وعدهٔ قیمت ویژه و پیام مشتری تعریف نشده‌اند. | بودجهٔ کمتر از قیمت ویژهٔ وعده‌داده‌شده و سقف سفارش. |
| MCR-RS04-11 | مخاطب همه/جدید/بازگشتی؛ روش خودکار یا کد صریح؛ سقف کل مصرف و سقف هر مشتری جدا. | MCR-T08, MCR-T10, MCR-T23 | D-S04 | PARTIAL | [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) | مخاطب، کوپن و maxUses وجود دارند. کنترل برخی پیشنهادها به یک‌بار محدود است و سقف عددی مستقل هر مشتری در DTO فعلی دیده نشد. | مشتری اول/بازگشتی و سقف کل در رقابت با سقف شخصی. |
| MCR-RS04-12 | سهمیه اختیاری، گروهی، مشترک محصول یا مستقل واریانت؛ سقف تابع موجودی قابل فروش و تعهدات. | MCR-T09, MCR-T23 | D-S04 | CONFLICT | [کلید سهمیه، 2188](../../../apps/api/prisma/schema.prisma#L2188) · [ثبت فروش دستی، 101](../../../apps/api/src/modules/campaigns/campaign-quotas.service.ts#L101) | کلید سهمیه مشترک محصول است. رزرو و موجودی در اعتبارسنجی لحاظ می‌شوند، اما کلید مستقل واریانت وجود ندارد. | هم‌زمانی سهمیهٔ محصول و واریانت و جلوگیری از کاهش زیر تعهد. |
| MCR-RS04-13 | فروش دستی افزایشی با سابقه و اصلاح؛ فقط سهمیه، نه موجودی، سفارش یا درآمد. | MCR-T09 | D-S04 | IMPLEMENTED | [ثبت فروش دستی، 101](../../../apps/api/src/modules/campaigns/campaign-quotas.service.ts#L101) · [کلید سهمیه، 2188](../../../apps/api/prisma/schema.prisma#L2188) | ذخیرهٔ شمار دستی با Revision و ثبت CampaignQuotaChange محدود به دفتر سهمیه است. | ثبت، اصلاح و رد تعدیل نامعتبر؛ عدم ایجاد سفارش و گردش انبار. |
| MCR-RS04-14 | فروش واقعی سایت طبق گردش سفارش و موجودی هر دو سهمیه و موجودی را کاهش دهد؛ رزرو در مانده لحاظ شود. | MCR-T09, MCR-T11, MCR-T12 | D-S04 | IMPLEMENTED | [Snapshot و رزرو، 577](../../../apps/api/src/modules/orders/orders.service.ts#L577) · [تسویهٔ سهمیه، 1631](../../../apps/api/src/modules/payments/payments.service.ts#L1631) · [آزادسازی/مصرف، 280](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L280) | ثبت سفارش رزرو را نگه می‌دارد و تأیید پرداخت سهمیه و موجودی را در مسیر فروش مصرف می‌کند. | رقابت آخرین واحد، Callback تکراری و شمار رزرو/فروش. |
| MCR-RS04-15 | پایان سهمیه یا بودجه موجب توقف همان پیشنهاد و بازگشت قیمت عادی در صورت امکان خرید؛ سایر محصولات ادامه؛ پایه تغییر نکند. | MCR-T07, MCR-T10, MCR-T12 | D-S04 | PARTIAL | [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [قیمت عمومی، 43](../../../apps/api/src/modules/promotions/promotion-presentation.ts#L43) · [طرح سهمیه، 192](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L192) | قاعدهٔ بودجه یا ماندهٔ ناکافی کنار گذاشته می‌شود. در سفارش مرکب تخصیص قسمت مجاز و ادامهٔ پیشنهاد برای سایر اقلام به‌صورت کامل دیده نشد. | سبد مخلوط، پایان بودجه و قیمت عادیِ قابل خرید. |
| MCR-RS04-16 | بهترین پیشنهاد معتبر بدون انباشت خودکار؛ اولویت پیشرفته و هشدار هم‌پوشانی. معنی دقیق اولویت در تعارض با بهترین قیمت باید در T03 تثبیت شود. | MCR-T07, MCR-T10, MCR-T24 | D-S04 | CONFLICT | [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [انتشار و کنترل Slug، 477](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L477) | انتخاب مرتب‌شده با اولویت به اولین پیشنهاد واجد شرایط می‌رسد. بیشینهٔ منفعت مشتری و هشدار هم‌پوشانی پیشنهادهای مستقل پوشش ندارند. | دو پیشنهاد هم‌زمان، کوپن، هم‌قیمت و تساوی اولویت. |
| MCR-RS04-17 | فهرست جدول، KPI، جست‌وجو و فیلتر وضعیت/تاریخ و صفحه‌بندی؛ نام قابل کلیک و عملیات متناسب وضعیت. | MCR-T20, MCR-T24 | D-S04 | PARTIAL | [فهرست کمپین، 552](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L552>) · [DTO فهرست، 250](../../../apps/api/src/modules/campaigns/dto/campaign.dto.ts#L250) | نام قابل کلیک، صفحه‌بندی و فیلتر موجودند. ظاهر لیستی و KPI عملیاتی کامل نیستند. | فیلتر وضعیت/تاریخ، شمار صحیح نتایج و عملیات بر اساس وضعیت. |
| MCR-RS04-18 | خلاصه کامل، چک‌لیست، پیش‌نمایش، پرش به مرحله اصلاح؛ خطای مانع جدا از هشدار؛ انتشار فوری/زمان‌دار با مجوز و اعتبارسنجی. | MCR-T24 | D-S04 | UI-REFINE | [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) · [بررسی بودجه، 54](../../../apps/api/src/modules/campaigns/campaign-operations.ts#L54) · [اعتبارسنجی انتشار، 711](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L711) | پیش‌نمایش، مانع/هشدار بودجه و اعتبارسنجی انتشار موجودند. خلاصهٔ فروش با پرش مرحله و پوشش انتشار فوری برای نوع فروش کامل نیست. | از خطای مانع به فیلد اصلاح و سپس انتشار یا زمان‌بندی مجاز. |
| MCR-RS04-19 | پس از انتشار مدیریت مستقل تب‌دار؛ هشدار و عملیات مرتبط سفارش از مسیر اصلی؛ حفظ رزرو و مغایرت‌گیری. | MCR-T24, MCR-T37 | D-S04 | PARTIAL | [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) · [وضعیت و سفارش، 90](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L90) · [ثبت مغایرت، 1977](../../../apps/api/src/modules/payments/payments.service.ts#L1977) | عملیات و مغایرت مسیرهای موجود دارند. مدیریت مستقل تب‌دار فروش و اتصال هشدارها به این مسیرها ناقص است. | ورود مستقیم پس از انتشار و پیگیری یک سفارش مرتبط بدون اثر روی رزرو. |
| MCR-RS04-20 | گزارش پیش‌فرض از شروع تا اکنون/پایان، بازه دلخواه، نمودار و جزئیات محصول/واریانت/مرجوعی؛ فروش مشمول و منتسب مستقل؛ KPI تبلیغ فقط با داده معتبر. | MCR-T39, MCR-T40 | D-S04 | PARTIAL | [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) · [نمای گزارش Growth، 160](../../../apps/admin/src/components/growth/growth-campaign-performance-view.tsx#L160) | روند و گزارش کمپین موجودند. قرارداد دسته/واریانت، Refund و فروش مشمول در همهٔ برش‌ها پوشش کامل ندارد. | دو بازه، سبد چندقلمی و تفکیک سفارش منتسب از فروش مشمول. |
| MCR-RS04-21 | تاریخچه فارسی با نام مدیر و قبل/بعد؛ UUID و JSON خام فقط فنی؛ تکثیر پیش‌نویس بدون سفارش، تاریخچه، آمار و مصرف سهمیه؛ سوابق پایان‌یافته محفوظ. | MCR-T18, MCR-T20 | D-S04 | PARTIAL | [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) | Revision و Audit وضعیت موجودند. مسیر تکثیر امن و نمایش کامل فارسی قبل/بعد در همهٔ اقدامات پوشش ندارد. | تکثیر و بررسی عدم انتقال مصرف/سفارش و نام عامل در Audit. |
| MCR-RS04-22 | صفحه عمومی کاتالوگ اختیاری با عنوان، توضیح، slug، بنر/تایمر اختیاری؛ پیشنهاد مشروط به‌عنوان قیمت قطعی نمایش داده نشود. | MCR-T24, MCR-T41 | D-S04 | CONFLICT | [محدودیت نوع لندینگ، 902](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L902) · [قیمت عمومی، 43](../../../apps/api/src/modules/promotions/promotion-presentation.ts#L43) · [مدل لندینگ، 2034](../../../apps/api/prisma/schema.prisma#L2034) | لندینگ برای هدف مدیریتی SALES صراحتاً رد می‌شود. قواعد نمایش مشروط در پروژکشن قیمت موجودند. | صفحهٔ عمومی اختیاری فروش، انتشار، و نمایش شرط بدون قیمت قطعی. |

### مرحله 05 — ساخت جشنواره
بازه تاریخی گروهی: 136–163
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS05-01 | ویزارد هشت‌مرحله‌ای: اطلاعات/تاریخ، محصولات، شرایط فروش، تم، طراحی لندینگ، جایگاه‌های نمایش، بازاریابی اختیاری، بازبینی/انتشار. | MCR-T25 | D-S05 | CONFLICT | [مراحل جشنواره، 3](../../../apps/admin/src/lib/campaigns/festival-wizard.ts#L3) · [ویزارد Admin، 95](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L95) | ویزارد فعلی هشت گام با جایگاه قبل از طراحی و گام Preview مستقل دارد. گام بازاریابی اختیاری وجود ندارد. | ترتیب هشت گام جدید، عبور اختیاری و بازگشت. |
| MCR-RS05-02 | ذخیره و ادامه، ذخیره پیش‌نویس، بازگشت و هشدار خروج با تغییر ذخیره‌نشده. | MCR-T25 | D-S05 | PARTIAL | [مراحل جشنواره، 3](../../../apps/admin/src/lib/campaigns/festival-wizard.ts#L3) · [ویزارد Admin، 95](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L95) | ادامهٔ پیش‌نویس از گام موجود پشتیبانی می‌شود. هشدار خروج برای همهٔ فرم‌های ذخیره‌نشده احراز نشد. | آزمون خروج و بارگذاری مجدد با دادهٔ ذخیره‌شده/ذخیره‌نشده. |
| MCR-RS05-03 | عنوان عمومی، توضیح و slug مشترک بدون تکرار فیلد؛ نام داخلی جدا و هدف داخلی اختیاری. | MCR-T25, MCR-T41 | D-S05 | PARTIAL | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [مدل لندینگ، 2034](../../../apps/api/prisma/schema.prisma#L2034) · [ویرایش لندینگ، 95](../../../apps/admin/src/components/campaigns/campaign-landing-editor.tsx#L95) | نام، Slug و فیلدهای عمومی در مدل‌های جدا ذخیره می‌شوند. فرم واحد بدون تکرار فیلد در جریان فعلی کامل نیست. | ایجاد و ویرایش عنوان عمومی و نام داخلی با یک Slug معتبر. |
| MCR-RS05-04 | چهار حالت عضویت: همه، دستی، قواعد پویا، مجموعه موجود؛ شامل/مستثنی دستی در دامنه پویا؛ گروه‌های ثابت یا پویا با زیرساخت مشترک. | MCR-T26 | D-S05 | PARTIAL | [دامنهٔ انتخاب، 95](../../../apps/api/src/modules/campaigns/campaign-selection.ts#L95) · [انتخاب مجموعه، 1007](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L1007) · [ویزارد Admin، 95](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L95) | منبع مجموعه و انتخاب محصول فعلی قابل‌استفاده‌اند. ترکیب کامل چهار حالت، گروه مشترک و استثنای دستی پوشش ندارد. | چهار حالت و شامل/مستثنی پس از تغییر قواعد پویا. |
| MCR-RS05-05 | نمایش ناموجود قابل تنظیم؛ موجودی واقعی امکان خرید را تعیین کند. | MCR-T26 | D-S05 | VERIFY | [انتخاب مجموعه، 1007](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L1007) · [منابع خودکار محصول، 554](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L554) · [واریانت و پیشنهاد PDP، 119](../../../apps/storefront/src/components/cart/product-purchase-panel.tsx#L119) | قابلیت خرید تابع موجودی است. کنترل اختصاصی نمایش ناموجود برای همهٔ منابع و سکشن‌ها شاهد مستقیم ندارد. | موجودی صفر با نمایش روشن/خاموش در لندینگ و PDP. |
| MCR-RS05-06 | تخفیف روی زیرمجموعه محصولات؛ ساخت یا انتخاب کمپین‌های فروش درجا با تمام امکانات ویزارد فروش؛ چند ارتباط یا بدون تخفیف؛ هشدار ناسازگاری دامنه/تاریخ. | MCR-T04, MCR-T26 | D-S05 | PARTIAL | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [دامنهٔ انتخاب، 95](../../../apps/api/src/modules/campaigns/campaign-selection.ts#L95) · [اعتبارسنجی انتشار، 711](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L711) | هدف‌گیری زیرمجموعه و جشنواره بدون قانون موجودند. ساخت یا انتخاب چند کمپین فروش درجا و هشدار ناسازگاری پیوندها فاقد مدل کامل‌اند. | اتصال چند قانون با دو زمان/دامنه، انتشار بی‌تخفیف و پیوند نامعتبر. |
| MCR-RS05-07 | بودجه جدا برای جشنواره تعریف نشود؛ جمع بودجه/هزینه فعالیت‌های مرتبط بدون شمارش دوباره. | MCR-T26, MCR-T39 | D-S05 | CONFLICT | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [بررسی بودجه، 54](../../../apps/api/src/modules/campaigns/campaign-operations.ts#L54) · [دامنهٔ تحلیل، 45](../../../apps/api/src/modules/campaigns/festival-analytics.service.ts#L45) | بودجه و Promotion خود جشنواره در مدل و مدیریت فعلی محاسبه می‌شوند. جمع بودجهٔ فعالیت‌های مرتبط بدون هم‌پوشانی تعریف نشده است. | جشنواره بدون بودجهٔ موازی و جمع یکتای فعالیت‌ها. |
| MCR-RS05-08 | ساخت یا انتخاب بازاریابی و لینک ردیابی اختیاری درجا؛ امکان عبور از مرحله اختیاری. | MCR-T14, MCR-T15, MCR-T26 | D-S05 | PARTIAL | [مقصد و ارتباط، 48](../../../apps/api/src/modules/campaigns/marketing-campaign.ts#L48) · [فرم لینک، 72](../../../apps/admin/src/components/site-settings/campaign-link-builder.tsx#L72) · [مراحل جشنواره، 3](../../../apps/admin/src/lib/campaigns/festival-wizard.ts#L3) | فرم و لینک مستقل و مدل ارتباط وجود دارند. گام اختیاری در ویزارد جشنواره موجود نیست. | عبور از گام و ایجاد/اتصال هر دو فعالیت از همان فرم. |
| MCR-RS05-09 | بازبینی نهایی و مدیریت بعد از انتشار با تب‌ها و بدون الزام بازگشت به ویزارد؛ طراحی و تنظیمات مشترک. | MCR-T27, MCR-T37 | D-S05 | PARTIAL | [خلاصه و عملیات، 185](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L185) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) | مسیر عملیات پس از انتشار موجود است. تب‌های اختصاصی و بازبینی یکپارچهٔ طراحی/جایگاه در گردش جدید ناقص‌اند. | ورود مستقیم به عملیات و تغییر مجاز طراحی بدون گشت در ویزارد. |
| MCR-RS05-10 | تکثیر پیش‌نویس با طرح، محصولات و تنظیمات بدون آمار و مصرف؛ اعتبارسنجی دوباره تاریخ و قیمت؛ فهرست جدولی وضعیت، تاریخ، جست‌وجو، فیلتر و اقدامات امن. | MCR-T18, MCR-T20, MCR-T27 | D-S05 | PARTIAL | [فهرست کمپین، 552](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L552>) · [ویرایش پیش‌نویس، 328](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L328) · [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) | فهرست و نسخه‌گذاری موجودند. گردش تکثیر جشنواره با پالایش آمار، مصرف و بازاعتبارسنجی کامل نیست. | تکثیر جشنوارهٔ پایان‌یافته و کنترل انتقال گزینشی داده‌ها. |

### مرحله 06 — کمپین بازاریابی
بازه تاریخی گروهی: 164–191 مشترک با مرحله ۷؛ مرز دقیق نامعلوم
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS06-01 | فرم ساده تک‌کاناله و عدم ساخت سیستم تبلیغاتی پیچیده؛ هدف و توضیح اختیاری و نام فعالیت. | MCR-T14 | D-S06 | IMPLEMENTED | [فرم بازاریابی، 230](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L230) · [کانال‌های فرم، 312](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L312) · [مقصد و ارتباط، 48](../../../apps/api/src/modules/campaigns/marketing-campaign.ts#L48) | ویرایشگر مستقل نام، کانال تکی و تنظیمات بازاریابی محدود دارد. زیرساخت Campaign مشترک استفاده می‌شود. | ساخت با کمترین فیلد، یک کانال و دسترسی معتبر. |
| MCR-RS06-02 | کانال‌های موجود Instagram، PPC شامل Google Ads، Organic، Influencer، Referral، Affiliate، Direct، Email حفظ؛ یک کانال در هر کمپین. | MCR-T14 | D-S06 | IMPLEMENTED | [کانال‌های فرم، 312](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L312) · [فرم بازاریابی، 230](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L230) | انتخابگر یک کانال و فهرست کانال‌های فعلی دارد. مقدارهای قدیمی نیز در فرم ویرایش حفظ می‌شوند. | بازخوانی و ذخیرهٔ همهٔ گزینه‌ها و رد بیش از یک مقدار. |
| MCR-RS06-03 | هزینه/بودجه صفر ممکن؛ مقصد معتبر و ارتباط اختیاری با فروش یا جشنواره. | MCR-T14 | D-S06 | IMPLEMENTED | [فرم بازاریابی، 230](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L230) · [روابط بازاریابی، 1969](../../../apps/api/prisma/schema.prisma#L1969) · [مقصد و ارتباط، 48](../../../apps/api/src/modules/campaigns/marketing-campaign.ts#L48) | پیش‌فرض مبلغ صفر، اعتبارسنجی مقصد و ارتباط اختیاری به جشنواره یا فروش وجود دارند. | ذخیرهٔ صفر، مقصد نامعتبر و اتصال/قطع رابطه. |
| MCR-RS06-04 | خطای دریافت هزینه ابتدا بازتولید و بررسی API/مجوز/داده شود؛ علت حدس زده نشود. | MCR-T14 | D-S06 | VERIFY | [فرم بازاریابی، 230](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L230) · [نمای گزارش Growth، 160](../../../apps/admin/src/components/growth/growth-campaign-performance-view.tsx#L160) · [داشبورد Growth، 120](../../../apps/api/src/modules/growth-attribution/growth-dashboard.service.ts#L120) | مسیر فرم و گزارش هزینه شناسایی شد. شواهد خطا شامل مسیر، پاسخ API، نقش و دادهٔ تکرارپذیر در دسترس نیستند. | ثبت پاسخ و نقش با هزینهٔ صفر، دادهٔ غایب و هزینهٔ موجود. |
| MCR-RS06-05 | اقدامات فهرست جزئیات، ویرایش، تکثیر، حذف ایمن پیش‌نویس بدون سابقه یا وابستگی، بایگانی پایان‌یافته؛ فعالیت مستقل با حذف/پایان دیگری از بین نرود. | MCR-T18, MCR-T20 | D-S06 | PARTIAL | [فهرست کمپین، 552](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L552>) · [ویرایش پیش‌نویس، 328](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L328) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) | ویرایش پیش‌نویس و جزئیات موجودند. بایگانی فعلی به جشنواره محدود است و گردش حذف/تکثیر امن بازاریابی پوشش کامل ندارد. | بایگانی پایان‌یافته، حذف بی‌وابستگی و حفظ فعالیت مستقل. |
| MCR-RS06-06 | بدون اتصال شبکه اجتماعی، ارسال تبلیغاتی SMS/email یا اتوماسیون جدید. | MCR-T14 | D-S06 | IMPLEMENTED | [فرم بازاریابی، 230](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L230) · [مقصد و ارتباط، 48](../../../apps/api/src/modules/campaigns/marketing-campaign.ts#L48) · [ساخت و اعتبارسنجی UTM، 49](../../../apps/api/src/modules/growth-attribution/campaign-links.service.ts#L49) | گردش فعلی فرم و انتساب است. ارسال تبلیغاتی یا اتصال شبکهٔ اجتماعی در مسیر بازاریابی ممیزی‌شده وجود ندارد. | ساخت کمپین بدون اثر Outbox تبلیغاتی و حفظ اعلان تراکنشی موجود. |

### مرحله 07 — لینک‌های ردیابی و انتساب
بازه تاریخی گروهی: 164–191 مشترک با مرحله ۶؛ مرز دقیق نامعلوم
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS07-01 | ساخت لینک مستقل و از زمینه کمپین؛ پرکردن خودکار اطلاعات زمینه‌ای؛ UTM source/medium/campaign/content و شناسه پایدار؛ تنظیمات پیشرفته اختیاری. | MCR-T15 | D-S07 | PARTIAL | [ساخت و اعتبارسنجی UTM، 49](../../../apps/api/src/modules/growth-attribution/campaign-links.service.ts#L49) · [فرم لینک، 72](../../../apps/admin/src/components/site-settings/campaign-link-builder.tsx#L72) · [مسیر Admin، 141](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L141>) | ساخت UTM و شناسهٔ پایدار موجود است و بعضی زمینه‌ها پر می‌شوند. پیوند مستقل سایدبار و پوشش همهٔ نوع فعالیت‌ها کامل نیست. | ساخت مستقل و از زمینهٔ هر نوع و کنترل همهٔ پارامترها. |
| MCR-RS07-02 | انتخاب مقصد معتبر، پیش‌نمایش و کپی؛ منوی مستقل موجود؛ بدون کوتاه‌کننده یا موتور انتساب جدید. | MCR-T15 | D-S07 | PARTIAL | [ساخت و اعتبارسنجی UTM، 49](../../../apps/api/src/modules/growth-attribution/campaign-links.service.ts#L49) · [فرم لینک، 72](../../../apps/admin/src/components/site-settings/campaign-link-builder.tsx#L72) · [سایدبار، 473](../../../apps/admin/src/lib/navigation/admin-navigation.ts#L473) | اعتبارسنجی، پیش‌نمایش و کپی در فرم وجود دارد. ورودی مستقل لینک زیر بازاریابی موجود نیست. | کپی و مقصد معتبر از منو و گردش کمپین. |
| MCR-RS07-03 | حفظ انتساب در پیمایش، سبد و Checkout؛ لینک داخلی منبع ورود را بازنویسی نکند. | MCR-T15 | D-S07 | VERIFY | [حفظ انتساب، 109](../../../apps/storefront/src/lib/analytics/session-attribution.ts#L109) · [کنترل Quote، 444](../../../apps/api/src/modules/orders/orders.service.ts#L444) · [محاسبهٔ Checkout، 918](../../../apps/api/src/modules/orders/orders.service.ts#L918) | ثبت Touch و انتقال به سفارش موجود است. مسیر لینک داخلی دارای پارامتر ردیابی تا سبد و Checkout نیازمند سناریوی شاهد است. | ورود خارجی، لینک داخلی، سبد و حفظ Touch مورد انتظار تا خرید. |
| MCR-RS07-04 | خرید قطعی یک بار؛ پرداخت ناموفق فروش نیست؛ مرجوعی اثر اصلاحی داشته باشد؛ فروش مشمول و منتسب جدا. | MCR-T15, MCR-T39 | D-S07 | PARTIAL | [وصول و Refund، 1](../../../apps/api/src/modules/growth-attribution/growth-revenue-events.ts#L1) · [Scope Quote و Attribution، 6](../../../apps/api/src/modules/campaigns/campaign-order-scope.ts#L6) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) | وصول و Refund ثبت می‌شوند و Scope بین Quote/Attribution تمایز دارد. فروش اقلام عضو جدا از فروش مشمول در گزارش فعلی کامل نیست. | پرداخت شکست‌خورده، Callback دوباره، Refund و سه جامعهٔ متمایز. |
| MCR-RS07-05 | لینک مقصد بعد پایان رفتار معتبر داشته باشد؛ گزارش فعلی KPI حفظ و داده ناموجود از صفر متمایز شود. | MCR-T15, MCR-T41 | D-S07 | PARTIAL | [پروژکشن دورهٔ تاریخی، 557](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L557) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [نمای گزارش Growth، 160](../../../apps/admin/src/components/growth/growth-campaign-performance-view.tsx#L160) | لندینگ تاریخی قابل پاسخ است، ولی محصولات خالی‌اند. حالت دادهٔ ناموجود و صفر همهٔ KPIها نیاز به تطبیق دارد. | لینک UTM پس از پایان و مقایسهٔ KPI صفر و بی‌داده. |

### مرحله 08 — کتابخانه تم
بازه تاریخی گروهی: 192–215
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS08-01 | کتابخانه کارت تصویری به‌جای پنل ثابت جزئیات؛ تم آماده و سفارشی؛ ویرایشگر مشترک کتابخانه و ویزارد. | MCR-T28 | D-S08 | UI-REFINE | [کتابخانهٔ تم Admin، 141](../../../apps/admin/src/components/campaigns/festival-theme-library.tsx#L141) · [ویزارد Admin، 95](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L95) · [نسخه و آرشیو تم، 165](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L165) | تم سفارشی و آماده و فیلدهای مشترک موجودند. انتخاب فعلی نمای جزئیات ثابت دارد؛ کارت تصویری به‌عنوان مسیر اصلی کامل نیست. | مرور کارت‌ها، انتخاب از ویزارد و ویرایش نسخه در هر دو مسیر. |
| MCR-RS08-02 | پالت اصلی ساده و تنظیمات پیشرفته کارت، سطح، حاشیه، نشان تخفیف و جشنواره، قیمت، نوار سهمیه، علاقه‌مندی/دکمه، فاصله، سایه، Hover و توضیح کوتاه در صورت پشتیبانی موجود. | MCR-T29 | D-S08 | PARTIAL | [فیلدهای تم، 44](../../../apps/admin/src/components/campaigns/festival-theme-fields.tsx#L44) · [پیش‌فرض تم، 1](../../../apps/api/src/modules/campaigns/festival-theme.ts#L1) · [کارت مشترک، 71](../../../apps/storefront/src/components/catalog/catalog-product-card.tsx#L71) | پالت و بعضی اجزای کارت قابل تنظیم‌اند. پوشش کامل فاصله، Hover و حالات توکن‌های خواسته‌شده احراز نشد. | تطبیق هر تنظیم مجاز با Preview و رندر واقعی کارت. |
| MCR-RS08-03 | پیش‌نمایش زنده هم‌زمان دسکتاپ و موبایل و نمای کامل؛ فقط محتوای پیش‌نمایش تم بگیرد. | MCR-T29 | D-S08 | UI-REFINE | [کتابخانهٔ تم Admin، 141](../../../apps/admin/src/components/campaigns/festival-theme-library.tsx#L141) · [فیلدهای تم، 44](../../../apps/admin/src/components/campaigns/festival-theme-fields.tsx#L44) · [پنجرهٔ Preview، 35](../../../apps/admin/src/components/campaigns/festival-live-preview.tsx#L35) | Preview تم و پنجرهٔ Preview لندینگ موجودند. نمای هم‌زمان دو دستگاه و تمام‌صفحه در ویرایشگر مشترک کامل نیست. | مقایسهٔ زندهٔ دو نما و عدم اثر تم روی پوسته Admin. |
| MCR-RS08-04 | تم‌های پایه محافظت‌شده و قابل کپی؛ تغییرات جشنواره از نسخه اصلی مستقل؛ ذخیره تم تازه صریح. | MCR-T28 | D-S08 | IMPLEMENTED | [کتابخانهٔ تم Admin، 141](../../../apps/admin/src/components/campaigns/festival-theme-library.tsx#L141) · [تم آماده و نسخه، 85](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L85) · [نسخه و آرشیو تم، 165](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L165) | تم آماده گزینهٔ تکثیر دارد. ذخیرهٔ نسخه روی تم سفارشی صریح است و تم انتخابی با نسخهٔ خود خوانده می‌شود. | حفاظت تم آماده و حفظ وضعیت نسخهٔ اولیه پس از تکثیر. |
| MCR-RS08-05 | نسخه‌بندی تم سفارشی؛ عدم تغییر خودکار جشنواره قبلی با نسخه تازه؛ انتخاب به‌روزرسانی با مدیر. | MCR-T28 | D-S08 | IMPLEMENTED | [نسخه و آرشیو تم، 165](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L165) · [تم آماده و نسخه، 85](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L85) · [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) | تم سفارشی نسخهٔ افزایشی دارد. طراحی جشنواره به نسخهٔ ثبت‌شده مراجعه می‌کند. | ساخت نسخهٔ تازه، بررسی عدم تغییر جشنوارهٔ قبلی و انتخاب صریح. |
| MCR-RS08-06 | حذف فقط تم بلااستفاده و آرشیو تم استفاده‌شده؛ پیش‌فرض خنثی نه Black Friday. | MCR-T28 | D-S08 | PARTIAL | [نسخه و آرشیو تم، 165](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L165) · [پیش‌فرض تم، 1](../../../apps/api/src/modules/campaigns/festival-theme.ts#L1) · [کتابخانهٔ تم Admin، 141](../../../apps/admin/src/components/campaigns/festival-theme-library.tsx#L141) | آرشیو موجود و انتخاب تم آرشیوی محدود است. حذف مشروط به عدم استفاده در API مدیریت تم مشاهده نشد. پیش‌فرض خنثی باید از گردش ایجاد تأیید شود. | آرشیو تم مصرف‌شده، حذف تم بدون مصرف و ایجاد با تم خنثی. |
| MCR-RS08-07 | هشدار کنتراست و جلوگیری از ترکیب خطرناک؛ بدون CSS آزاد یا صفحه‌ساز پیچیده. | MCR-T29 | D-S08 | PARTIAL | [فیلدهای تم، 44](../../../apps/admin/src/components/campaigns/festival-theme-fields.tsx#L44) · [پیش‌فرض تم، 1](../../../apps/api/src/modules/campaigns/festival-theme.ts#L1) · [نسخه و آرشیو تم، 165](../../../apps/api/src/modules/campaigns/festival-theme-library.service.ts#L165) | قالب محدود تم و کنترل رنگ موجود است. قاعدهٔ دقیق رد/هشدار کنتراست برای همهٔ ترکیب‌های منتخب به شاهد نیاز دارد. | نسبت کنتراست حالت عادی و Hover، هشدار و رد ترکیب خطرناک در API. |

### مرحله 09 — طراح لندینگ
بازه تاریخی گروهی: 216–243
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS09-01 | محیط سه‌ستونه RTL: فهرست سکشن راست، پیش‌نمایش مرکز، تنظیمات چپ؛ تمام‌صفحه و پنل‌های جمع‌شونده. | MCR-T30 | D-S09 | UI-REFINE | [طراح Admin، 214](../../../apps/admin/src/components/campaigns/festival-designer.tsx#L214) · [پنجرهٔ Preview، 35](../../../apps/admin/src/components/campaigns/festival-live-preview.tsx#L35) | طراح فرم و فهرست سکشن دارد و Preview در پنجرهٔ جدا باز می‌شود. چیدمان سه‌ستونه با تنظیمات و Preview در همان صفحه وجود ندارد. | سه ستون RTL، باز و بسته کردن پنل و تمام‌صفحه با کیبورد. |
| MCR-RS09-02 | کتابخانه تصویری سکشن‌ها، حفظ سکشن معتبر؛ افزودن، ویرایش، تکثیر در صورت مجاز بودن، حذف، فعال/غیرفعال، Drag & Drop و دکمه جابه‌جایی. | MCR-T30 | D-S09 | UI-REFINE | [افزودن و ترتیب سکشن، 103](../../../apps/admin/src/components/campaigns/festival-designer.tsx#L103) · [Drag & Drop، 282](../../../apps/admin/src/components/campaigns/festival-designer.tsx#L282) · [اعتبارسنجی سکشن و زمان، 107](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L107) | افزودن، حذف، فعال‌سازی، Drag & Drop و دکمه وجود دارند. نوع سکشن یکتا است و تکثیر محدود بر اساس شناسهٔ پایدار و کتابخانهٔ تصویری کامل نیست. | افزودن/جابجایی/حذف با دکمه و Drag و تکثیر نوع مجاز. |
| MCR-RS09-03 | پیش‌نمایش زنده بدون انتشار و کلیک روی بخش برای انتخاب؛ Renderer واقعی فروشگاه، نماهای موبایل/تبلت/دسکتاپ/تمام‌صفحه. | MCR-T32 | D-S09 | UI-REFINE | [پنجرهٔ Preview، 35](../../../apps/admin/src/components/campaigns/festival-live-preview.tsx#L35) · [Renderer پیش‌نمایش، 80](../../../apps/storefront/src/components/campaigns/festival-preview-bridge.tsx#L80) · [سیاست Preview، 1](../../../apps/storefront/src/app/campaign-preview/page.tsx#L1) | Preview با Renderer فروشگاه در پنجرهٔ جدا موجود است. انتخاب سکشن با کلیک و همگام‌سازی در چیدمان سه‌ستونه پوشش کامل ندارد. | انتخاب بخش در Preview، حالت ذخیره‌نشده و چهار اندازهٔ نما. |
| MCR-RS09-04 | رسانه جدا موبایل و دسکتاپ، راهنمای ابعاد، پیش‌نمایش Crop، alt و fallback ثابت رسانه متحرک. | MCR-T31 | D-S09 | PARTIAL | [فرم رسانه و سکشن، 88](../../../apps/admin/src/components/campaigns/festival-section-editor.tsx#L88) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) · [رسانهٔ واکنش‌گرا، 130](../../../apps/storefront/src/components/home/homepage-hero.tsx#L130) | رسانهٔ desktop/mobile و fallback ثابت در Renderer وجود دارند. راهنمای Crop، Alt قابل‌کنترل و آمادگی تمام انواع سکشن جدا بررسی شوند. | تصویر متحرک با fallback، دو نسبت و متن جایگزین واقعی. |
| MCR-RS09-05 | CTA از صفحات معتبر فروشگاه یا anchor سکشن، مسیر خام فقط پیشرفته. | MCR-T31 | D-S09 | PARTIAL | [فرم رسانه و سکشن، 88](../../../apps/admin/src/components/campaigns/festival-section-editor.tsx#L88) · [اعتبارسنجی سکشن و زمان، 107](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L107) · [لندینگ فروشگاه، 259](../../../apps/storefront/src/components/campaigns/festival-landing.tsx#L259) | CTA و مقصد معتبر پشتیبانی می‌شوند. انتخابگر anchor معتبر با تمایز ورودی پیشرفته در همهٔ سکشن‌ها کامل نیست. | مقصد داخلی و anchor حذف‌شده با خطای قابل اقدام. |
| MCR-RS09-06 | زمان‌بندی پیش‌فرض ارثی جشنواره و تنظیم مستقل پیشرفته در محدوده معتبر؛ تایمر پایان جشنواره، کمپین مرتبط یا تاریخ معتبر. | MCR-T31 | D-S09 | PARTIAL | [اعتبارسنجی سکشن و زمان، 107](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L107) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) · [اعلان و تایمر، 136](../../../apps/storefront/src/components/layout/storefront-announcement.tsx#L136) | زمان ارثی و مستقل در محدودهٔ جشنواره کنترل می‌شود. منبع تایمرِ کمپین فروش مرتبط به مدل اتصال وابسته است. | تایمر ارثی، زمان اختصاصی و مرز نامعتبر با دو فعالیت مرتبط. |
| MCR-RS09-07 | منابع محصول از عضویت و گروه‌های ثابت/پویا و قیمت مشترک؛ پرفروش فقط در صورت وجود داده معتبر؛ هشدار سکشن خالی در ادمین و عدم نمایش عمومی. | MCR-T31 | D-S09 | PARTIAL | [منابع خودکار محصول، 554](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L554) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) · [انتخاب مجموعه، 1007](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L1007) | منابع خودکار و انتخاب صریح موجودند. پرفروش دارای شاهد، هشدار دادهٔ خالی و حذف عمومی در تمام گروه‌ها کامل نیست. | محصول خالی و پرفروش بی‌داده، فیلتر دامنه و خروجی واقعی سکشن. |
| MCR-RS09-08 | همه محصولات پیش‌فرض فعال؛ خاموش فقط با وجود مسیر معتبر جایگزین. | MCR-T31 | D-S09 | CONFLICT | [اعتبارسنجی سکشن و زمان، 107](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L107) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) | اعتبارسنجی فعلی روشن بودن همهٔ محصولات را در تمام دوره اجباری می‌کند. مسیر خاموش‌کردن با جایگزین معتبر وجود ندارد. | خاموش شدن فقط با مسیر جایگزین قابل‌خزش و قابل‌خرید. |
| MCR-RS09-09 | سکشن استاندارد و شخصی‌سازی محدود؛ بدون صفحه‌ساز آزاد، CSS دلخواه یا Renderer موازی. | MCR-T30, MCR-T31 | D-S09 | IMPLEMENTED | [افزودن و ترتیب سکشن، 103](../../../apps/admin/src/components/campaigns/festival-designer.tsx#L103) · [اعتبارسنجی سکشن و زمان، 107](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L107) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) | نوع‌های استاندارد و تنظیمات ساختاریافته از مسیر Renderer مشترک استفاده می‌کنند. CSS آزاد جزو قرارداد ورودی طراح ممیزی‌شده نیست. | ذخیرهٔ سکشن معتبر و رد نوع و فیلد خارج از قرارداد. |
| MCR-RS09-10 | پیش‌نمایش خالی قبلاً مشاهده و با داده رندر شد؛ نقص قطعی فرض نشود؛ امنیت، no-store/noindex، بدون Analytics عمومی یا خرید/مصرف سهمیه. | MCR-T32 | D-S09 | VERIFY | [سیاست Preview، 1](../../../apps/storefront/src/app/campaign-preview/page.tsx#L1) · [Renderer پیش‌نمایش، 80](../../../apps/storefront/src/components/campaigns/festival-preview-bridge.tsx#L80) · [پنجرهٔ Preview، 35](../../../apps/admin/src/components/campaigns/festival-live-preview.tsx#L35) | مسیر Preview و رندر دادهٔ نمونه و کنترل خرید قابل مشاهده‌اند. خالی بودن گذشته به‌عنوان نقص فعلی بازتولید نشد و پذیرش امنیت/ماتیریس حالت‌ها لازم است. | Fixture خالی و پر، اعتبار پیام و مبدأ، no-store/noindex و نبود خرید یا Measure عمومی. |

### مرحله 10 — نمایش جشنواره در فروشگاه
بازه تاریخی گروهی: 244–298
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS10-01 | جایگاه‌ها در ویزارد به‌صورت مستقل از یکدیگر، با ارث‌بری تم و override محلی؛ حفظ هدر و فوتر واقعی. | MCR-T35 | D-S10 | PARTIAL | [تنظیم جایگاه، 37](../../../apps/admin/src/components/campaigns/campaign-placement-style-fields.tsx#L37) · [ویزارد Admin، 95](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L95) · [جایگاه‌های پوسته فروشگاه، 19](<../../../apps/storefront/src/app/(shop)/layout.tsx#L19>) | جایگاه اعلان و منو در تنظیمات و پوستهٔ اصلی وجود دارند. ارث‌بری تم و override مستقل یکدست برای تمام جایگاه‌ها کامل نیست. | کنترل مستقل جایگاه و حفظ پوسته با دو override متفاوت. |
| MCR-RS10-02 | نوار اعلان دارای رنگ/تصویر مجزا موبایل و دسکتاپ، تایمر اختیاری، لینک، ارتفاع و کنترل پس‌زمینه متن با روشن/خاموش، رنگ و شفافیت. | MCR-T35 | D-S10 | PARTIAL | [اعلان و تایمر، 136](../../../apps/storefront/src/components/layout/storefront-announcement.tsx#L136) · [تنظیم جایگاه، 37](../../../apps/admin/src/components/campaigns/campaign-placement-style-fields.tsx#L37) | تصویر واکنش‌گرا، ارتفاع، تایمر و لینک موجودند. رنگ پس‌زمینهٔ نوشته در Renderer محاسبه می‌شود و کنترل روشن/خاموش و شفافیت جدا ندارد. | اعلان روی تصویر با پس‌زمینه روشن/خاموش و Opacity هر دستگاه. |
| MCR-RS10-03 | آیتم منوی جشنواره با نام کوتاه، آیکون اختیاری و تم؛ ساختار اصلی منو حفظ شود. | MCR-T35 | D-S10 | IMPLEMENTED | [جایگاه منو، 24](../../../apps/storefront/src/components/layout/campaign-navigation-item.tsx#L24) · [جایگاه‌های پوسته فروشگاه، 19](<../../../apps/storefront/src/app/(shop)/layout.tsx#L19>) | آیتم منو با عنوان، آیکون اختیاری و رنگ در پوستهٔ موجود افزوده می‌شود. | نام کوتاه و بلند، آیکون خاموش و چیدمان اصلی دسکتاپ و موبایل. |
| MCR-RS10-04 | بنر اختصاصی اسلایدر اصلی خانه با تصاویر جدا و موقعیت قابل تعیین بین اسلایدهای موجود؛ حذف پس از پایان و حفظ ترتیب/داده اصلی؛ ردیف اضافی قدیمی بازنگردد. | MCR-T35 | D-S10 | MISSING | [هیروی اصلی، 108](../../../apps/storefront/src/components/home/storefront-home.tsx#L108) · [دادهٔ صفحهٔ خانه، 36](<../../../apps/storefront/src/app/(shop)/page.tsx#L36>) · [رسانهٔ واکنش‌گرا، 130](../../../apps/storefront/src/components/home/homepage-hero.tsx#L130) | صفحهٔ خانه اسلایدهای Homepage را می‌خواند. درج جایگاه مستقل جشنواره با موقعیت بین اسلایدهای اصلی و حذف زمان‌دار در این مسیر وجود ندارد. | اسلاید قبل/میان/بعد، شروع و پایان و حفظ ترتیب اسلایدهای معمول. |
| MCR-RS10-05 | هیرو/اسلایدر لندینگ مستقل از اسلایدر خانه و اعلان؛ استفاده از رفتار و کامپوننت اسلایدر موجود. | MCR-T33, MCR-T35 | D-S10 | IMPLEMENTED | [لندینگ فروشگاه، 259](../../../apps/storefront/src/components/campaigns/festival-landing.tsx#L259) · [هیروی اصلی، 108](../../../apps/storefront/src/components/home/storefront-home.tsx#L108) · [رسانهٔ واکنش‌گرا، 130](../../../apps/storefront/src/components/home/homepage-hero.tsx#L130) · [اعلان و تایمر، 136](../../../apps/storefront/src/components/layout/storefront-announcement.tsx#L136) | لندینگ و خانه دادهٔ جدا به HomepageHero می‌دهند و اعلان جدا رندر می‌شود. | تغییر اسلایدر لندینگ و بررسی عدم اثر روی خانه و اعلان. |
| MCR-RS10-06 | رسانه واکنش‌گرا، برش، زمان، حرکت، CTA و متن اختیاری، Overlay قابل تنظیم؛ متن حک‌شده روی تصویر بدون تکرار؛ Preview. | MCR-T33, MCR-T35 | D-S10 | PARTIAL | [رسانهٔ واکنش‌گرا، 130](../../../apps/storefront/src/components/home/homepage-hero.tsx#L130) · [تنظیم جایگاه، 37](../../../apps/admin/src/components/campaigns/campaign-placement-style-fields.tsx#L37) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) | رسانهٔ واکنش‌گرا، حرکت کاهش‌پذیر و CTA موجودند. کنترل کامل Overlay و حالت متن تصویریِ بدون تکرار به سناریوی شاهد نیاز دارد. | Media جدا، Crop و Overlay با تصویر دارای متن در Preview. |
| MCR-RS10-07 | بنرهای موضوعی صفحه دسته، محصول و کاتالوگ طبق جایگاه‌های موجود؛ بدون افزودن جایگاه جدید صرفاً از روی تصویر ماکاپ. | MCR-T35 | D-S10 | PARTIAL | [جایگاه دسته، 91](<../../../apps/storefront/src/app/(catalog-detail)/categories/[slug]/page.tsx#L91>) · [جایگاه محصول، 97](<../../../apps/storefront/src/app/(catalog-detail)/products/[slug]/page.tsx#L97>) · [تنظیم جایگاه، 37](../../../apps/admin/src/components/campaigns/campaign-placement-style-fields.tsx#L37) | جایگاه دسته و محصول خوانده می‌شود. پوشش کاتالوگ و مرز بین جایگاه‌های فعلی نیاز به تعیین دامنه و شاهد دارد. | نمایش جایگاه در مسیرهای معتبر و حذف پس از پایان. |
| MCR-RS10-08 | تم کامل کارت تنها در لندینگ فعال؛ کارت عادی و هدیه‌یاب خارج لندینگ بدون تم جشنواره، با قیمت/تگ/سهمیه واقعی. | MCR-T34 | D-S10 | IMPLEMENTED | [کارت مشترک، 71](../../../apps/storefront/src/components/catalog/catalog-product-card.tsx#L71) · [لندینگ فروشگاه، 259](../../../apps/storefront/src/components/campaigns/festival-landing.tsx#L259) · [فیلترهای لندینگ، 48](../../../apps/storefront/src/components/campaigns/festival-products.tsx#L48) | Variant جشنواره در رندر لندینگ فعال یا پیش‌نمایش استفاده می‌شود. کارت عادی و Gift variant مستقل‌اند. | مقایسهٔ کارت Gift، عادی و جشنواره در حالت فعال/منقضی. |
| MCR-RS10-09 | تصویر مربع ۱:۱، Hover، تصویر دوم، علاقه‌مندی و تعامل/انیمیشن کامپوننت اصلی؛ امکانات اضافه تصویر الزام جدید نیست. | MCR-T34 | D-S10 | PARTIAL | [کارت مشترک، 71](../../../apps/storefront/src/components/catalog/catalog-product-card.tsx#L71) | نسبت مربع و رفتار کارت فعلی موجودند. تعامل تصویر دوم و علاقه‌مندی به‌عنوان قابلیت همگانی در کارت فعلی احراز نشد؛ جدول تصمیم آن‌ها را تابع کامپوننت موجود می‌داند. | پذیرش در حد کنترل‌های واقعاً موجود و سنجش کاهش حرکت. |
| MCR-RS10-10 | بخش فشرده پیشنهاد جشنواره در PDP نزدیک قیمت و واریانت، سهمیه واقعی و تایمر اختیاری؛ وضعیت ناموجود و سهمیه تمام از هم متمایز. | MCR-T34 | D-S10 | PARTIAL | [واریانت و پیشنهاد PDP، 119](../../../apps/storefront/src/components/cart/product-purchase-panel.tsx#L119) · [کارت مشترک، 71](../../../apps/storefront/src/components/catalog/catalog-product-card.tsx#L71) | انتخاب واریانت، پیشنهاد و نمایش سهمیه موجودند. بلوک فشردهٔ کمپین با تایمر اختیاری و تفکیک تمام حالت‌ها پوشش کامل ندارد. | PDP با واریانت عادی، مشمول، سهمیه تمام و موجودی صفر. |
| MCR-RS10-11 | حذف همه فیلترها و مرتب‌سازی کاربر در لندینگ؛ ترتیب مدیریتی و سکشن‌های دسته/بودجه اختیاری؛ همه محصولات با پیمایش افزایشی و دسترسی فوتر. | MCR-T33 | D-S10 | CONFLICT | [فیلترهای لندینگ، 48](../../../apps/storefront/src/components/campaigns/festival-products.tsx#L48) · [لینک‌های صفحه‌بندی، 159](../../../apps/storefront/src/components/campaigns/festival-products.tsx#L159) · [رندر سکشن و رسانه، 407](../../../apps/api/src/modules/campaigns/festival-design.service.ts#L407) | فیلتر و مرتب‌سازی سمت کاربر فعال‌اند. صفحه‌بندی HTML و دسترسی فوتر وجود دارند و قابل حفظ‌اند. | لندینگ بدون کنترل فیلتر با ترتیب مدیریتی، پیمایش و لینک HTML. |
| MCR-RS10-12 | فیلتر و مرتب‌سازی قیمت کاتالوگ عادی با قیمت عمومی معتبر و قرارداد واریانت سازگار باشد. | MCR-T36 | D-S10 | VERIFY | [فیلتر و مرتب‌سازی عمومی، 117](../../../apps/api/src/modules/catalog/catalog-facets-query.ts#L117) · [قیمت عمومی، 43](../../../apps/api/src/modules/promotions/promotion-presentation.ts#L43) · [قیمت واریانت، 526](../../../apps/api/src/modules/catalog/catalog-variants.service.ts#L526) | فیلتر موجود روی قیمت واریانت و نمایش تخفیف در پروژکشن قیمت انجام می‌شود. انطباق ترتیب نتایج با قیمت عمومی هدف به آزمون چندواریانتی وابسته است. | ترتیب قیمت، فیلتر بودجه و قیمت معتبر PDP/Checkout. |
| MCR-RS10-13 | نمایش قیمت، تخفیف و مبلغ هر ردیف سبد و جمع سفارش؛ پیشنهاد مشروط واضح؛ مازاد سهمیه با تأیید قیمت عادی. | MCR-T36 | D-S10 | PARTIAL | [صفحهٔ سبد، 1](<../../../apps/storefront/src/app/(shop)/cart/page.tsx#L1>) · [صفحهٔ Checkout، 1](<../../../apps/storefront/src/app/(shop)/checkout/page.tsx#L1>) · [محاسبهٔ Checkout، 918](../../../apps/api/src/modules/orders/orders.service.ts#L918) · [طرح سهمیه، 192](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L192) | جمع و تخفیف در Checkout موجودند. بخش‌بندی واحدهای مازاد سهمیه با تأیید صریح و نمایش شرط در همهٔ ردیف‌ها کامل نیست. | سبد مخلوط و تغییر Quote با تأیید قیمت واحدهای مازاد. |
| MCR-RS10-14 | فقط یک جشنواره فعال؛ جلوگیری از هم‌پوشانی برنامه‌ریزی؛ پایان جشنواره تمام کمپین‌های فروش و بازاریابی مرتبط را پایان دهد، مستقل‌ها بدون اثر؛ رزرو معتبر محفوظ. | MCR-T16, MCR-T17 | D-S10 | CONFLICT | [انتشار و کنترل Slug، 477](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L477) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [گذار زمان‌بندی، 449](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L449) | کنترل تداخل وابسته به Slug است. گذار Job و دستی روی رکورد منفرد است و آبشار علّی ارتباط‌ها وجود ندارد. | دو Slug هم‌پوشان، فعالیت مستقل و حفظ رزرو هنگام پایان. |
| MCR-RS10-15 | چیدمان حرفه‌ای و مدرن، سکشن‌های استاندارد و پیش‌نمایش زنده؛ بدون سیستم موازی یا صفحه‌ساز آزاد. | MCR-T33, MCR-T35 | D-S10 | UI-REFINE | [لندینگ فروشگاه، 259](../../../apps/storefront/src/components/campaigns/festival-landing.tsx#L259) · [طراح Admin، 214](../../../apps/admin/src/components/campaigns/festival-designer.tsx#L214) · [Renderer پیش‌نمایش، 80](../../../apps/storefront/src/components/campaigns/festival-preview-bridge.tsx#L80) | سکشن استاندارد و Preview مشترک وجود دارند. تطبیق چیدمان حرفه‌ای و ظاهر ماکاپ به پذیرش دیداری وابسته است. | رندر نمونهٔ مصوب در دو نما و تطبیق ۹ ماکاپ مرتبط. |
| MCR-RS10-16 | اصلاح صریح مرحله ۱۰: تم کارت خارج لندینگ اعمال نشود؛ در صورت سهمیه تمام و موجودی عادی مثبت، خرید با قیمت عادی ادامه دارد. | MCR-T34 | D-S10 | PARTIAL | [کارت مشترک، 71](../../../apps/storefront/src/components/catalog/catalog-product-card.tsx#L71) · [فیلترهای لندینگ، 48](../../../apps/storefront/src/components/campaigns/festival-products.tsx#L48) · [واریانت و پیشنهاد PDP، 119](../../../apps/storefront/src/components/cart/product-purchase-panel.tsx#L119) · [طرح سهمیه، 192](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L192) | مرز تم در کارت موجود است. Checkout در نبود تمام سهمیه، تقسیم واحدهای مشمول/عادی را تضمین نمی‌کند. | پس از اتمام سهمیه، کارت عادی و خرید قیمت عادی در سبد مخلوط. |

### مرحله 11 — قیمت، تخفیف و سهمیه
بازه تاریخی گروهی: 299–322
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS11-01 | درصد و مبلغ تخفیف روی قیمت پایه اصلی؛ بهترین قیمت معتبر بین عادی و پیشنهاد، بدون stacking خودکار؛ فیلد پایه از کد تعیین شود. | MCR-T07 | D-S11 | CONFLICT | [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) · [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [اعتبارسنجی قیمت کاتالوگ، 119](../../../apps/api/src/modules/catalog/catalog-publication.ts#L119) | پایهٔ ورودی تخفیف unitSalePriceToman است و انتخاب اولین پیشنهاد معتبر است. compareAtPrice شاهد پایهٔ تجاری مستقل نیست. | دو قیمت پایه/فروش و چند پیشنهاد با Tie-break مصوب. |
| MCR-RS11-02 | بودجه فقط تخفیف اضافه نسبت به قیمت فروش عادی را مصرف کند؛ کل تخفیف جدا گزارش شود؛ مساوی یا ضعیف‌تر بدون مصرف سهمیه/بودجه. | MCR-T07, MCR-T39 | D-S11 | CONFLICT | [تجمیع بودجه، 13](../../../apps/api/src/modules/promotions/promotion-budget.ts#L13) · [بررسی بودجه، 54](../../../apps/api/src/modules/campaigns/campaign-operations.ts#L54) · [مدل Quote، 2167](../../../apps/api/prisma/schema.prisma#L2167) | تعهد فعلی جمع تخفیف کالا و ارسال و پاداش معرفی است. فیلد مستقل «اضافه نسبت به قیمت فروش» در Quote دیده نمی‌شود. | ثبت کل تخفیف و اضافه، با مصرف صفر برای پیشنهاد بی‌مزیت. |
| MCR-RS11-03 | رزرو موجودی، سهمیه و بودجه در ثبت سفارش/شروع مسیر پرداخت، نه افزودن به سبد؛ رزرو معتبر بعد پایان تا انقضا محفوظ؛ پرداخت دیرهنگام در مسیر مغایرت‌گیری. | MCR-T11 | D-S11 | PARTIAL | [Snapshot و رزرو، 577](../../../apps/api/src/modules/orders/orders.service.ts#L577) · [آزادسازی/مصرف، 280](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L280) · [ثبت مغایرت، 1977](../../../apps/api/src/modules/payments/payments.service.ts#L1977) | رزرو در ثبت سفارش، ثبت مغایرت و آزادسازی موجودند. حفظ رزرو و بودجه بعد پایان با پیشنهاد چندکمپینی به آزمون نیاز دارد. | سفارش قبل پایان، Callback دیرهنگام و نتیجهٔ مبهم تا استعلام. |
| MCR-RS11-04 | تعداد بیش از سهمیه با قیمت عادی برای واحدهای مازاد و تأیید صریح مشتری؛ قیمت قبل از Checkout دوباره محاسبه و تغییر مبلغ تأیید شود. | MCR-T10, MCR-T36 | D-S11 | CONFLICT | [طرح سهمیه، 192](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L192) · [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [کنترل Quote، 444](../../../apps/api/src/modules/orders/orders.service.ts#L444) · [محاسبهٔ Checkout، 918](../../../apps/api/src/modules/orders/orders.service.ts#L918) | کمبود سهمیه باعث رد تخصیص پیشنهاد برای سبد می‌شود. Quote معتبر بازقیمت‌گذاری می‌شود، ولی تخصیص واحد مازاد به قیمت عادی وجود ندارد. | سبد بیش از سهمیه و تأیید صریح قیمت جدید پیش از ثبت. |
| MCR-RS11-05 | لغو یا بازپرداخت واقعی اقلام، مقدار متناظر سهمیه و بودجه را فقط یک بار بازگرداند؛ بازاستفاده فقط در کمپین فعال. | MCR-T12 | D-S11 | CONFLICT | [آزادسازی/مصرف، 280](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L280) · [Refund و Ledger، 348](../../../apps/api/src/modules/finance/payment-refunds.service.ts#L348) · [مرجوعی سفارش، 423](../../../apps/api/src/modules/orders/order-returns.service.ts#L423) · [تجمیع بودجه، 13](../../../apps/api/src/modules/promotions/promotion-budget.ts#L13) | جریان رزرو باز آزاد می‌شود و Refund اصلاح کیف پول دارد. برگشت سهمیهٔ Captureشده و بودجهٔ متناظر Refund طبق D-43 جاری نیست. | مرجوعی جزئی و تکراری، فعال/پایان‌یافته و قفل بازاستفاده. |
| MCR-RS11-06 | افت موجودی مانده قابل فروش را محدود و هشدار تولید کند؛ سقف ثبت‌شده خودکار تغییر نکند. | MCR-T09 | D-S11 | IMPLEMENTED | [کسری موجودی، 245](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L245) · [ثبت فروش دستی، 101](../../../apps/api/src/modules/campaigns/campaign-quotas.service.ts#L101) · [طرح سهمیه، 192](../../../apps/api/src/modules/campaigns/campaign-quota.ts#L192) | موجودی قابل فروش و کسری محاسبه می‌شود؛ حد ثبت‌شده با Revision و ورودی مدیر عوض می‌شود. | افت موجودی پس از ثبت سهمیه، هشدار کسری و ثبات limit. |
| MCR-RS11-07 | واریانت تازه با قواعد عمومی معتبر مشمول؛ قیمت ویژه یا سهمیه اختصاصی نیاز به تعیین دارد. | MCR-T08 | D-S11 | PARTIAL | [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) · [کلید سهمیه، 2188](../../../apps/api/prisma/schema.prisma#L2188) · [قیمت واریانت، 526](../../../apps/api/src/modules/catalog/catalog-variants.service.ts#L526) | دامنهٔ عمومی محصول و نرخ واریانت موجودند. قیمت ویژه و سهمیهٔ مستقل واریانت برای موجودیت تازه تعریف نشده‌اند. | افزودن واریانت به پیشنهاد عمومی و اختلاف با قانون اختصاصی. |
| MCR-RS11-08 | پیش‌فرض مستقل برای چندواریانت و برابر تک‌واریانت؛ قیمت پیش‌فرض ویژه نامعتبر یا غیرقابل خرید نمایش داده نشود؛ جایگزین صادقانه. | MCR-T08, MCR-T12 | D-S11 | PARTIAL | [قیمت واریانت، 526](../../../apps/api/src/modules/catalog/catalog-variants.service.ts#L526) · [اعتبارسنجی قیمت کاتالوگ، 119](../../../apps/api/src/modules/catalog/catalog-publication.ts#L119) · [قیمت عمومی، 43](../../../apps/api/src/modules/promotions/promotion-presentation.ts#L43) · [پیش‌نمایش قیمت، 75](../../../apps/admin/src/components/campaigns/campaign-product-price-preview.tsx#L75) | کاتالوگ قیمت پیش‌فرض و قیمت مؤثر واریانت دارد. قاعدهٔ ویژهٔ پیش‌فرض، سرایت به تک‌واریانت و جایگزین معتبر پوشش ندارد. | کارت و PDP در قیمت نامعتبر، ناموجود و تک/چند واریانت. |
| MCR-RS11-09 | توسعه موتور موجود و تست هم‌زمانی/پرداخت، ثبت محصول و Gift Finder؛ بدون موتور موازی. | MCR-T11, MCR-T12 | D-S11 | PARTIAL | [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) · [Snapshot و رزرو، 577](../../../apps/api/src/modules/orders/orders.service.ts#L577) · [ثبت مغایرت، 1977](../../../apps/api/src/modules/payments/payments.service.ts#L1977) | موتور مشترک و تست رگرسیون موجودند. تست تعامل قواعد نسخهٔ ۲ با PF/GF و پرداخت در گیت T11/T12 و T44 لازم است. | تست یکپارچهٔ پرداخت، آخرین واحد، PF و Gift Finder روی کاندید. |

### مرحله 12 — چرخه عمر
بازه تاریخی گروهی: 323–342
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS12-01 | وضعیت مفهومی پیش‌نویس، آماده، زمان‌بندی، فعال، متوقف، پایان و بایگانی؛ استفاده از مدل فعلی تا حد ممکن. | MCR-T16 | D-S12 | IMPLEMENTED | [مدل Campaign، 1950](../../../apps/api/prisma/schema.prisma#L1950) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [گذار زمان‌بندی، 449](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L449) | مدل مراحل موجود، archivedAt و گذار با Revision را پوشش می‌دهد. | مقایسهٔ تمام وضعیت‌ها و محدودیت بایگانی با جدول چرخه. |
| MCR-RS12-02 | گذار خودکار سمت سرور و کنترل دستی؛ انتشار فوری با مجوز و اعتبارسنجی. | MCR-T16 | D-S12 | PARTIAL | [Job کمپین، 9](../../../apps/api/src/modules/campaigns/campaign-publisher.ts#L9) · [گذار زمان‌بندی، 449](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L449) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [اعتبارسنجی انتشار، 711](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L711) | گذار خودکار و دستی موجود است. اقدام PUBLISH_NOW فعلاً به جشنواره محدود است. | زمان‌بندی، انتشار فوری، نقش غیرمجاز و زمان نامعتبر. |
| MCR-RS12-03 | توقف هماهنگ مرتبط‌ها با حفظ رزرو معتبر؛ ازسرگیری فقط موارد متوقف به علت جشنواره و معتبر از نظر زمان و شرط؛ موارد دستی متوقف باقی بمانند. | MCR-T17 | D-S12 | MISSING | [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [گذار زمان‌بندی، 449](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L449) · [روابط بازاریابی، 1969](../../../apps/api/prisma/schema.prisma#L1969) | گذار رکورد منفرد است. ثبت علت توقف جشنواره و ازسرگیری انتخابی وابسته‌های معتبر وجود ندارد. | توقف دستی پیشین، توقف علّی و ازسرگیری با شرط معتبر. |
| MCR-RS12-04 | توقف مدت را تمدید نمی‌کند؛ تمدید پیش از پایان با بررسی تداخل و مرتبط‌ها؛ هم‌پوشانی جشنواره رد شود نه توقف خودکار دیگری. | MCR-T17 | D-S12 | CONFLICT | [ویرایش پیش‌نویس، 328](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L328) · [انتشار و کنترل Slug، 477](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L477) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) | ویرایش پس از DRAFT محدود است و تداخل فقط برای Slug مشترک کنترل می‌شود. تمدید معتبر یک فعالیت فعال با وابسته‌ها پوشش ندارد. | تمدید قبل پایان و تداخل دو Slug بدون توقف دیگری. |
| MCR-RS12-05 | ویرایش فعال با اعتبارسنجی، نسخه و تاریخچه؛ تغییر حساس با تأیید اثر؛ سوابق سفارش تغییر نکند. | MCR-T18 | D-S12 | CONFLICT | [ویرایش پیش‌نویس، 328](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L328) · [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) · [مدل Quote، 2167](../../../apps/api/prisma/schema.prisma#L2167) | ویرایش فعال صراحتاً محدود است. Revision و Quote تاریخی موجودند، اما فرم و تأیید اثر برای تغییر حساس روی فعالیت فعال وجود ندارد. | ویرایش فعال، کنترل Revision و حفظ Snapshot سفارش قبل از تغییر. |
| MCR-RS12-06 | حذف فقط پیش‌نویس بدون اثر و وابستگی؛ بایگانی سایر موارد مجاز؛ پایان‌یافته دوباره باز نشود، تکثیر به پیش‌نویس جدید بدون سابقه/مصرف. | MCR-T18 | D-S12 | PARTIAL | [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [ویرایش پیش‌نویس، 328](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L328) · [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) | پایان و بایگانی جشنواره با شرط وضعیت وجود دارند. گردش امن تکثیر و حذف پیش‌نویسِ بی‌وابستگی کامل نیست. | رد حذف وابسته، تکثیر بدون مصرف و منع بازگشایی پایان‌یافته. |
| MCR-RS12-07 | نام فعالیت قابل کلیک و منوی اقدامات متناسب با وضعیت. | MCR-T20 | D-S12 | PARTIAL | [فهرست کمپین، 552](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L552>) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) · [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) | نام قابل کلیک و گذار مشروط موجودند. فهرست کنونی منوی کامل اقدامات برای هر نوع و وضعیت ندارد. | منوی سطر با چند وضعیت و نقش و پیام عملیات نامعتبر. |
| MCR-RS12-08 | تقویم فارسی و تهران، ذخیره UTC؛ پردازش پس از اختلال سرور و ابطال کش هدفمند. | MCR-T16 | D-S12 | PARTIAL | [زمان تهران، 1](../../../apps/api/src/modules/campaigns/campaign-calendar.ts#L1) · [Job کمپین، 9](../../../apps/api/src/modules/campaigns/campaign-publisher.ts#L9) · [گذار زمان‌بندی، 449](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L449) · [Cache لندینگ، 22](../../../apps/storefront/src/lib/campaigns/public-campaigns.ts#L22) | ورودی تهران و پردازش دوره‌ای موجودند و صفحهٔ عمومی مستقیم می‌خواند. سناریوی اختلال و ابطال هدفمند کش فراتر از خواندن بدون cache احراز نشده است. | راه‌اندازی مجدد پس از مرز زمانی تهران و بررسی Cache و Sitemap. |
| MCR-RS12-09 | پیش‌نمایش قبل، فعال و بعد پایان بدون اثر واقعی؛ تاریخچه فارسی قبل/بعد، عامل و دلیل. | MCR-T18, MCR-T32 | D-S12 | PARTIAL | [پنجرهٔ Preview، 35](../../../apps/admin/src/components/campaigns/festival-live-preview.tsx#L35) · [Renderer پیش‌نمایش، 80](../../../apps/storefront/src/components/campaigns/festival-preview-bridge.tsx#L80) · [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) | پیش‌نمایش و تراکنش Audit موجودند. انتخاب نمای قبل/فعال/پایان با علت و تاریخچهٔ کامل در گردش واحد احراز نشده است. | سه وضعیت Preview بدون اثر عمومی و مشاهدهٔ عامل و علت. |

### مرحله 13 — باشگاه مشتریان
بازه تاریخی گروهی: 343–358
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS13-01 | مصرف کیف پول پیش‌فرض مجاز، با محدودیت قابل تنظیم در هر کمپین؛ سقف بر مبلغ کالاهای واجد شرایط بعد تخفیف و قبل ارسال. | MCR-T13 | D-S13 | PARTIAL | [رزرو کیف پول، 50](../../../apps/api/src/modules/wallet/wallet-checkout.service.ts#L50) · [محاسبهٔ Checkout، 918](../../../apps/api/src/modules/orders/orders.service.ts#L918) · [DTO تخفیف، 41](../../../apps/api/src/modules/promotions/dto/promotion.dto.ts#L41) | Quote اعتبار و سقف Policy موجود است. سوییچ و محدودیت مستقل کمپین در قرارداد ذخیرهٔ Promotion وجود ندارد. | سبد مخلوط قبل ارسال، تنظیم کمپین و سقف مصرف اعتبار. |
| MCR-RS13-02 | انتخاب بهترین کد یا پیشنهاد خودکار بدون انباشت و با اطلاع مشتری؛ ارسال رایگان فقط در صورت واجد شرایط بودن و اجازه ترکیب. | MCR-T10, MCR-T13 | D-S13 | CONFLICT | [محاسبهٔ Checkout، 918](../../../apps/api/src/modules/orders/orders.service.ts#L918) · [انتخاب پیشنهاد، 498](../../../apps/api/src/modules/promotions/promotions.service.ts#L498) · [محاسبهٔ تخفیف، 83](../../../apps/api/src/modules/promotions/promotion-engine.ts#L83) | ورودی کوپن مجموعهٔ پیشنهادها را فیلتر می‌کند و تنها یک Promotion اعمال می‌شود. انتخاب هم‌زمان بهترین و ترکیب مشروط ارسال تعریف نشده است. | خودکار/کوپن، ارسال مجاز/نامجاز و پیام مشتری. |
| MCR-RS13-03 | پاداش خرید به‌صورت پیش‌فرض مطابق باشگاه موجود، قابل غیرفعال کردن در هر کمپین؛ مبنا مبلغ خالص اقلام واجد شرایط پس از تخفیف و اعتبار، بدون ارسال. | MCR-T13 | D-S13 | PARTIAL | [رزرو کیف پول، 50](../../../apps/api/src/modules/wallet/wallet-checkout.service.ts#L50) · [مبنای پاداش، 40](../../../apps/api/src/modules/wallet/purchase-reward-basis.ts#L40) · [Snapshot و رزرو، 577](../../../apps/api/src/modules/orders/orders.service.ts#L577) | مبنای پاداش از Snapshot و اقلام واجد شرایط قابل خواندن است. کنترل غیرفعال‌سازی پاداش در سطح کمپین پوشش ندارد. | اقلام واجد شرایط بعد اعتبار، حذف ارسال و غیرفعال‌سازی کمپین. |
| MCR-RS13-04 | معرفی دوستان و سیاست‌های قبلی بدون محدودیت جدید؛ اعتبار در سبد مختلط فقط اقلام مجاز. | MCR-T13 | D-S13 | PARTIAL | [محاسبهٔ Checkout، 918](../../../apps/api/src/modules/orders/orders.service.ts#L918) · [رزرو کیف پول، 50](../../../apps/api/src/modules/wallet/wallet-checkout.service.ts#L50) · [Worker معرفی، 367](../../../apps/api/src/modules/referrals/referral-grant.worker.ts#L367) | چرخه معرفی و تخصیص در Quote وجود دارند. رفتار اقلام مختلط در قانون ویژهٔ کمپین و حفظ تمام سیاست‌های قبلی نیاز به رگرسیون دارد. | سبد واجد/غیرواجد، Policy معرفی و نبود محدودیت جدید. |
| MCR-RS13-05 | رزرو اتمیک با پرداخت/سهمیه و Ledger موجود، حفظ سیاست مرجوعی و انقضا؛ نه بازطراحی باشگاه. | MCR-T11, MCR-T13 | D-S13 | IMPLEMENTED | [رزرو کیف پول سفارش، 663](../../../apps/api/src/modules/orders/orders.service.ts#L663) · [مدل Ledger، 2620](../../../apps/api/prisma/schema.prisma#L2620) · [رزرو کیف پول، 50](../../../apps/api/src/modules/wallet/wallet-checkout.service.ts#L50) · [Refund و Ledger، 348](../../../apps/api/src/modules/finance/payment-refunds.service.ts#L348) · [تسویهٔ سهمیه، 1631](../../../apps/api/src/modules/payments/payments.service.ts#L1631) | رزرو و Quote در گردش سفارش و Capture در کنترل تراکنشی پرداخت با Ledger و مسیر اصلاح Refund انجام می‌شوند. | شکست قطعی/مبهم، callback تکراری، انقضا و برگشت اتمیک. |
| MCR-RS13-06 | گزارش و بودجه تخفیف، اعتبار، پاداش و معرفی جدا؛ عدم موتور مالی موازی. | MCR-T13, MCR-T39 | D-S13 | CONFLICT | [تجمیع بودجه، 13](../../../apps/api/src/modules/promotions/promotion-budget.ts#L13) · [بررسی بودجه، 54](../../../apps/api/src/modules/campaigns/campaign-operations.ts#L54) · [مدل Quote، 2167](../../../apps/api/prisma/schema.prisma#L2167) · [Worker معرفی، 367](../../../apps/api/src/modules/referrals/referral-grant.worker.ts#L367) | گزارش بعضی اعداد جداست ولی committedCampaignIncentives پاداش معرفی را در ماندهٔ بودجهٔ تبلیغی کم می‌کند. | سقف مستقل با گزارش تفکیک تخفیف، اعتبار، پاداش و معرفی. |

### مرحله 14 — مرکز عملیات
بازه تاریخی گروهی: 359–380
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS14-01 | مدیریت اختصاصی هر فعالیت با تب‌های مناسب نوع، نه سایدبار جدید؛ بعد انتشار ورود مستقیم و بدون ویزارد. | MCR-T37 | D-S14 | UI-REFINE | [مسیر Admin، 141](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L141>) · [ویزارد Admin، 95](../../../apps/admin/src/components/campaigns/festival-wizard.tsx#L95) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) | مرکز عملیات موجود است. تب‌ها و مسیر ورود مستقیم بعد انتشار بین انواع فعالیت یک الگوی کامل مشترک ندارند. | ورود مستقیم هر نوع بعد انتشار در نقش‌های مجاز. |
| MCR-RS14-02 | تب نمای کلی پیش‌فرض با وضعیت، KPI ضروری، هشدار و مرتبط‌ها؛ مدیریت فروش متصل از درون جشنواره با مرجع مشترک. | MCR-T37 | D-S14 | PARTIAL | [مرکز عملیات API، 46](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L46) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [روابط بازاریابی، 1969](../../../apps/api/prisma/schema.prisma#L1969) | وضعیت و KPI عملیات موجودند. مدیریت فروش از درون جشنواره و نمای مرتبط‌ها به مدل روابط فروش وابسته‌اند. | مدیریت فعالیت مرتبط و اثر تغییر در هر دو نما. |
| MCR-RS14-03 | جدول محصول، جست‌وجو، فیلتر، عملیات گروهی، باز کردن واریانت‌ها. | MCR-T37 | D-S14 | PARTIAL | [کسری موجودی، 245](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L245) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [انتخابگر محصول، 91](../../../apps/admin/src/components/campaigns/campaign-product-search.tsx#L91) | فهرست سهمیه صفحه‌بندی می‌شود و انتخابگر جدا موجود است. عملیات گروهی و بازکردن واریانت در مرکز عملیات کامل نیست. | جست‌وجو، فیلتر و به‌روزرسانی گروهی محصول/واریانت. |
| MCR-RS14-04 | هشدار اولویت‌دار فارسی با زمان و مسیر اقدام؛ آستانه پیش‌فرض و تنظیم محدود؛ تازه‌سازی سبک دوره‌ای و دستی، آخرین موفقیت، خطا و داده کهنه. | MCR-T38 | D-S14 | PARTIAL | [مرکز عملیات API، 46](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L46) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [کسری موجودی، 245](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L245) | زمان checkedAt و چند هشدار وجود دارد. اولویت زمانی، آستانه و تفکیک خطا/دادهٔ کهنه در تازه‌سازی دوره‌ای کامل نیست. | پاسخ موفق، قطع API، ادامه نمای داده کهنه و رفع هشدار. |
| MCR-RS14-05 | خلاصه سفارش و جدول مرتبط با لینک به عملیات اصلی سفارش؛ شمارش یکتای سفارش و انتساب اقلام در تجمیع. | MCR-T37, MCR-T39 | D-S14 | PARTIAL | [وضعیت و سفارش، 90](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L90) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [Scope Quote و Attribution، 6](../../../apps/api/src/modules/campaigns/campaign-order-scope.ts#L6) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) | خلاصه و جدول سفارش بر Scope موجود متکی‌اند. تجمیع مبلغ اقلام مرتبط در برابر کل سفارش نیاز به تکمیل دارد. | جدول یکتای سفارش با پیوند و عدد صحیح چهار قلم هم‌پوشان. |
| MCR-RS14-06 | اقدامات حساس با اعتبارسنجی اثر، مجوز، تأیید و تاریخچه؛ پایان‌یافته خوانا با تکثیر و اصلاح مجاز بدون بازنویسی سابقه. | MCR-T18, MCR-T37 | D-S14 | PARTIAL | [گذار و Audit، 378](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L378) · [Revision کمپین، 805](../../../apps/api/src/modules/campaigns/campaigns.service.ts#L805) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) | گذار حساس با Revision و Audit کنترل می‌شود و خواندن پایان‌یافته ممکن است. تأیید اثر و تکثیر در همهٔ نوع فعالیت‌ها کامل نیست. | اقدام غیرمجاز، Revision قدیمی، تأیید و تاریخچهٔ فعالیت پایان‌یافته. |
| MCR-RS14-07 | بازاریابی ساده؛ تب‌های پیشنهادی جشنواره: نمای کلی، محصولات، کمپین فروش، طراحی و نمایش، سفارش‌ها، بازاریابی، گزارش و تاریخچه؛ ماکاپ FES-UI-09. | MCR-T14, MCR-T37 | D-S14 | UI-REFINE | [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [ناوبری جزئیات، 487](<../../../apps/admin/src/app/(dashboard)/campaigns/page.tsx#L487>) · [فرم بازاریابی، 230](../../../apps/admin/src/components/campaigns/marketing-campaign-editor.tsx#L230) | تب‌ها و گزارش/عملیات موجودند. چینش کامل تب‌های FES-UI-09 و مدیریت مشترک فروش مرتبط پوشش ندارند. | پذیرش ماکاپ FES-UI-09 در دسکتاپ و موبایل. |
| MCR-RS14-08 | هشدار سهمیه، قیمت نامعتبر، بودجه، مغایرت پرداخت، انتشار/رسانه و نزدیک پایان؛ بدون موتور هشدار موازی. | MCR-T38 | D-S14 | PARTIAL | [کسری موجودی، 245](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L245) · [مرکز عملیات Admin، 188](../../../apps/admin/src/components/campaigns/campaign-operations-center.tsx#L188) · [وضعیت و سفارش، 90](../../../apps/api/src/modules/campaigns/campaign-operations-center.service.ts#L90) · [ثبت مغایرت، 1977](../../../apps/api/src/modules/payments/payments.service.ts#L1977) | کسری، قیمت ناقص، وضعیت انتشار و پرداخت قابل مشاهده‌اند. هشدار اولویت‌دار برای تمام موضوع‌ها و اقدام مستقیم کامل نیست. | هشت حالت هشدار و پیوند رفع بدون صف یا موتور موازی. |

### مرحله 15 — گزارش‌ها و تحلیل
بازه تاریخی گروهی: 381–400
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS15-01 | نمای کلی KPI و نمودار گروه‌بندی فروش، محصول، تخفیف، سهمیه و بازاریابی؛ بازه زمانی و خروجی فیلترشده Excel/CSV. | MCR-T40 | D-S15 | PARTIAL | [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [دامنهٔ تحلیل، 45](../../../apps/api/src/modules/campaigns/festival-analytics.service.ts#L45) · [بازهٔ گزارش، 17](../../../apps/admin/src/components/growth/campaign-report-period.tsx#L17) | KPI، روند و بازه در نمای گزارش موجودند. خروجی فیلترشده Excel/CSV در مسیر ممیزی‌شده مشاهده نشد. | تطبیق ردیف، بازه، قالب، مجوز و مجموع خروجی با گزارش. |
| MCR-RS15-02 | گزارش محصول و واریانت با مرتب‌سازی تعداد، ارزش، تخفیف و سهمیه؛ دسته‌های هم‌پوشان بدون جمع مضاعف. | MCR-T39, MCR-T40 | D-S15 | PARTIAL | [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) · [دامنهٔ تحلیل، 45](../../../apps/api/src/modules/campaigns/festival-analytics.service.ts#L45) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) | گروه‌های گزارش موجودند. تفکیک کامل واریانت و اصلاح جمع دسته‌های هم‌پوشان در همهٔ نماها پوشش ندارد. | محصول چنددسته و چندواریانت با مرتب‌سازی و شمار یکتا. |
| MCR-RS15-03 | فروش اقلام عضو حتی بدون تخفیف، فروش واقعاً دارای تخفیف و فروش منتسب سه شاخص جدا؛ مبلغ کل سفارش مرتبط جدا. | MCR-T39 | D-S15 | CONFLICT | [Scope Quote و Attribution، 6](../../../apps/api/src/modules/campaigns/campaign-order-scope.ts#L6) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) · [مدل Quote، 2167](../../../apps/api/prisma/schema.prisma#L2167) | Scope از Quote یا Attribution شکل می‌گیرد. جامعهٔ مستقل اقلام عضوِ بدون تخفیف و جداسازی مبلغ قلم از کل سفارش کامل نیست. | Fixture چهار سفارش شامل عضو، مشمول، منتسب و هم‌پوشان. |
| MCR-RS15-04 | فروش دستی فقط سهمیه و نه درآمد یا سفارش؛ داده ناموجود و صفر جدا؛ شاخص سود فقط در صورت وجود هزینه تأمین و داده مالی معتبر از زیرساخت مشترک. | MCR-T39 | D-S15 | PARTIAL | [ثبت فروش دستی، 101](../../../apps/api/src/modules/campaigns/campaign-quotas.service.ts#L101) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [داشبورد Growth، 120](../../../apps/api/src/modules/growth-attribution/growth-dashboard.service.ts#L120) | فروش دستی فقط در سهمیه ثبت می‌شود. تمایز دادهٔ ناموجود و صفر و شرط محاسبهٔ سود برای تمام KPIهای تازه نیاز به پوشش اثباتی دارد. | فروش دستی بدون درآمد، هزینهٔ تأمین ناموجود و صفر معتبر. |
| MCR-RS15-05 | قیف و بازدید مشتری جدید/بازگشتی فقط با داده معتبر موجود؛ حفظ گزارش‌های موجود و عدم ساخت موتور تحلیل جدید. | MCR-T15, MCR-T40 | D-S15 | PARTIAL | [داشبورد شاخص‌ها، 226](../../../apps/admin/src/components/growth/growth-dashboard-view.tsx#L226) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) | قیف و داده‌های رشد در مسیر فعلی موجودند. تفکیک معتبر بازدید مشتری تازه و بازگشتی برای همهٔ نماهای کمپین احراز نشده است. | قیف با دادهٔ معتبر، کاربر ناشناس و گزارش با دادهٔ غایب. |
| MCR-RS15-06 | مقایسه فعالیت‌ها بر اساس کل، روز، سفارش، میانگین ارزش سفارش و تخفیف، نرمال‌سازی طول دوره. | MCR-T40 | D-S15 | MISSING | [نمای گزارش Growth، 160](../../../apps/admin/src/components/growth/growth-campaign-performance-view.tsx#L160) · [گزارش جشنواره، 362](../../../apps/admin/src/components/growth/festival-analytics-view.tsx#L362) · [بازهٔ گزارش، 17](../../../apps/admin/src/components/growth/campaign-report-period.tsx#L17) | گزارش منفرد و بازه وجود دارند. محاسبه و نمای مقایسهٔ فعالیت‌ها با نرمال‌سازی طول دوره مشاهده نشد. | دو فعالیت با دوره‌های متفاوت، کل، روز، سفارش و میانگین. |
| MCR-RS15-07 | مرجوعی و بازپرداخت تاریخی با تاریخ اصلاح و سابقه اصلی؛ تفکیک تخفیف، اعتبار، پاداش، وصول و هزینه تبلیغ. | MCR-T39 | D-S15 | PARTIAL | [وصول و Refund، 1](../../../apps/api/src/modules/growth-attribution/growth-revenue-events.ts#L1) · [Refund و Ledger، 348](../../../apps/api/src/modules/finance/payment-refunds.service.ts#L348) · [تجمیع بودجه، 13](../../../apps/api/src/modules/promotions/promotion-budget.ts#L13) · [اقلام و مبالغ گزارش، 56](../../../apps/api/src/modules/campaigns/festival-analytics-query.ts#L56) | اصلاح Refund در گزارش وصول و Snapshot موجودند. گزارش یکپارچهٔ اقلام با تفکیک همهٔ تخفیف، اعتبار، پاداش و هزینه کامل نیست. | Refund در روز بعد و حفظ تاریخ اصلی، مقادیر وصول/هزینه مستقل. |
| MCR-RS15-08 | هماهنگی با رودمپ مستقل مالی؛ عدم ورود به حسابداری خرید و تأمین یا ایجاد موتور سود موازی. | MCR-T39 | D-S15 | IMPLEMENTED | [وصول و Refund، 1](../../../apps/api/src/modules/growth-attribution/growth-revenue-events.ts#L1) · [Refund و Ledger، 348](../../../apps/api/src/modules/finance/payment-refunds.service.ts#L348) · [دامنهٔ تحلیل، 45](../../../apps/api/src/modules/campaigns/festival-analytics.service.ts#L45) | مسیر بازپرداخت و وصول از زیرساخت مالی فعلی خوانده می‌شود و گزارش جشنواره موتور سود مجزا ندارد. | بازبینی معیار گزارش با منبع مالی و عدم محاسبه از هزینهٔ نامعتبر. |

### مرحله 16 — سئو و عملکرد
بازه تاریخی گروهی: 401–424
| شناسه بازسازی | متن نیازمندی | تسک پیشنهادی | مرجع تصمیم | وضعیت HEAD | شاهد کد | یافتهٔ ممیزی | آزمون یا معیار لازم |
|---|---|---|---|---|---|---|---|
| MCR-RS16-01 | URL عمومی پایدار برای دوره تکرارشونده مستقل از دوره تجاری؛ پیکربندی صفحه پس از پایان و پیش‌معرفی اختیاری بدون تخفیف زودهنگام. | MCR-T41 | D-S16 | PARTIAL | [انتشار و کنترل Slug، 477](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L477) · [پروژکشن دورهٔ تاریخی، 557](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L557) · [مدل لندینگ، 2034](../../../apps/api/prisma/schema.prisma#L2034) | Slug تکرارشونده و نمای تاریخی وجود دارند. صفحهٔ پیش‌معرفی اختیاری و پیکربندی مستقل پس از پایان کامل نیستند. | همان URL در پیش‌معرفی، فعالیت، توقف و پایان بدون تخفیف زودهنگام. |
| MCR-RS16-02 | SEO title/description/slug/share image پیش‌فرض و قابل ویرایش؛ سیاست هوشمند index/noindex قابل کنترل برای صفحه عمومی واجد شرایط؛ Canonical، Sitemap و UTM هماهنگ. | MCR-T41 | D-S16 | CONFLICT | [Metadata لندینگ، 47](<../../../apps/storefront/src/app/(campaigns)/campaigns/[slug]/page.tsx#L47>) · [Sitemap کمپین، 873](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L873) · [فرادادهٔ عمومی، 594](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L594) | عنوان و توضیح از لندینگ می‌آیند. Metadata همهٔ جشنواره‌ها را noindex می‌کند و Sitemap آن‌ها را کنار می‌گذارد. | پیش‌فرض قابل کنترل، سیاست index و Canonical/UTM/Sitemap مطابق T03. |
| MCR-RS16-03 | Redirect دائمی slug فقط به مقصد معادل؛ داده ساختاریافته مطابق قیمت و موجودی عمومی واقعی؛ پیشنهاد مشروط قیمت قطعی محسوب نشود. | MCR-T41 | D-S16 | VERIFY | [Metadata لندینگ، 47](<../../../apps/storefront/src/app/(campaigns)/campaigns/[slug]/page.tsx#L47>) · [قیمت عمومی، 43](../../../apps/api/src/modules/promotions/promotion-presentation.ts#L43) · [قرارداد Redirect، 16](../../../apps/storefront/src/lib/seo/redirects.ts#L16) | Canonical و قیمت مشروط موجودند. زنجیرهٔ 301 تغییر Slug جشنواره و JSON-LD برای دوره‌های تازه/تاریخی شاهد کامل ندارد. | HTTP 301 مقصد معادل و دادهٔ ساختاریافته مطابق قیمت و موجودی. |
| MCR-RS16-04 | صفحه‌بندی سرور و پیمایش افزایشی با لینک HTML قابل خزش؛ بدون ایجاد انبوه URL فیلتر ایندکس‌پذیر. | MCR-T33, MCR-T41, MCR-T43 | D-S16 | PARTIAL | [لینک‌های صفحه‌بندی، 159](../../../apps/storefront/src/components/campaigns/festival-products.tsx#L159) · [فیلترهای لندینگ، 48](../../../apps/storefront/src/components/campaigns/festival-products.tsx#L48) · [Metadata لندینگ، 47](<../../../apps/storefront/src/app/(campaigns)/campaigns/[slug]/page.tsx#L47>) | لینک HTML قبل/بعد و nofollow فیلتر وجود دارند. حذف فیلتر لندینگ و حفظ شاخص‌ها پس از آن لازم است. | پیمایش افزایشی، HTML بدون JavaScript و جلوگیری از ایندکس حالت‌های فیلتر. |
| MCR-RS16-05 | رسانه بهینه متناسب دستگاه، حرکت کاهش‌پذیر و کش هدفمند در تغییر/پایان؛ اعتبارسنجی مستقل سرور؛ بدون موتور SEO جدید یا رگرسیون Gift Finder. | MCR-T43 | D-S16 | PARTIAL | [رسانهٔ واکنش‌گرا، 130](../../../apps/storefront/src/components/home/homepage-hero.tsx#L130) · [Cache لندینگ، 22](../../../apps/storefront/src/lib/campaigns/public-campaigns.ts#L22) · [Cache Sitemap، 17](../../../apps/storefront/src/lib/seo/public-sitemap-source.ts#L17) | رسانهٔ واکنش‌گرا و کاهش حرکت موجودند. خواندن تازه با no-store و کش Sitemap زمان‌دار است، ابطال هدفمند با رویداد و رگرسیون Gift Finder نیاز به آزمون دارد. | پایان/تغییر و کش، دستگاه کند، قیمت معتبر سرور و Gift Finder. |
| MCR-RS16-06 | مقایسه Production Build در موبایل/دسکتاپ؛ هدف CWV p75: LCP حداکثر ۲٫۵ ثانیه، INP حداکثر ۲۰۰ میلی‌ثانیه، CLS حداکثر ۰٫۱؛ سنجش میدانی در صورت داده کافی. | MCR-T43 | D-S16 | VERIFY | [رسانهٔ واکنش‌گرا، 130](../../../apps/storefront/src/components/home/homepage-hero.tsx#L130) · [Cache لندینگ، 22](../../../apps/storefront/src/lib/campaigns/public-campaigns.ts#L22) · [Cache Sitemap، 17](../../../apps/storefront/src/lib/seo/public-sitemap-source.ts#L17) | ساختار رندر و کش شاهد ایستا دارد. اندازه‌گیری هم‌شرط Production Build، p75 و دادهٔ میدانی برای این بند موجود نیست. | Baseline و کاندید با داده و شبکهٔ یکسان و هدف LCP/INP/CLS. |
| MCR-RS16-07 | پس از پایان، محصولات عضویت آخرین انتشار با قیمت و موجودی فعلی کاتالوگ قابل دسترسی و خرید باشند؛ پیشنهاد قدیمی، سهمیه و تایمر منقضی حذف شوند. | MCR-T42 | D-S16 | CONFLICT | [پروژکشن دورهٔ تاریخی، 557](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L557) · [Metadata لندینگ، 47](<../../../apps/storefront/src/app/(campaigns)/campaigns/[slug]/page.tsx#L47>) · [فرادادهٔ عمومی، 594](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L594) | دورهٔ تاریخی emptyProducts می‌دهد و Renderer نمایش کالا را به active محدود می‌کند. کالاهای عضوِ قابل خرید پس از پایان ارائه نمی‌شوند. | انتشار، پایان، حذف تایمر و پیشنهاد، و خرید با قیمت و موجودی جاری. |
| MCR-RS16-08 | محصول حذف/غیرفعال پنهان، ناموجود طبق سیاست، پیشنهاد مستقل معتبر جدید مجاز؛ سکشن تخفیف منقضی حذف، کارت عادی؛ در نبود محصول مسیر کاتالوگ معتبر؛ تاریخچه فقط مدیریت. این جزئیات جمع‌بندی پیشنهادی تکمیلی مرحله ۱۶ هستند و در T03 با مدیر تثبیت شوند. | MCR-T42 | D-S16 | VERIFY | [پروژکشن دورهٔ تاریخی، 557](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L557) · [فرادادهٔ عمومی، 594](../../../apps/api/src/modules/campaigns/campaign-landings.service.ts#L594) · [Metadata لندینگ، 47](<../../../apps/storefront/src/app/(campaigns)/campaigns/[slug]/page.tsx#L47>) | Fallback عمومی کاتالوگ موجود است. سیاست عضویت انتشار، OOS، پیشنهاد مستقل و کارت عادی در دورهٔ تاریخی هم در کد کامل نیست و هم در T03 به تصمیم نیاز دارد. | سناریوهای حذف/ناموجود، پیشنهاد مستقل، کارت عادی، آرشیو و حالت بدون محصول. |

## ۲. شواهد استاتیک تاریخی برای شروع ممیزی
مرجع همه ردیف‌ها: [SHA ممیزی قبلی](https://github.com/amirhosseinhamidian/hamidian-silver/tree/a7f94388ce0306cee56cd1fe758cda7474332b99). این‌ها نتایج خواندن مستقیم فایل در گفتگوی قبلی هستند، نه شاهد وضعیت HEAD جدید یا اجرای تست.
| حوزه | مسیر/خط تاریخی | یافته و نوع شکاف | تسک |
|---|---|---|---|
| معماری | `apps/api/prisma/schema.prisma`؛ Campaign, CampaignPromotion, CampaignQuota | یک Promotion برای هر Campaign؛ روابط بازاریابی موجود؛ رابطه چند کمپین فروش با جشنواره و سهمیه variant لازم است | T04–T06,T09 |
| قیمت | `apps/api/src/modules/promotions/promotion-engine.ts:83–147`؛ `promotions.service.ts:490–593`؛ `promotion-presentation.ts` | مبنای unitSalePriceToman و بازگشت اولین پیشنهاد معتبر؛ تعارض با قرارداد جدید | T07–T10 |
| بودجه | `apps/api/src/modules/promotions/promotion-budget.ts`؛ `apps/api/src/modules/campaigns/campaign-operations.ts:48–102` | پاداش معرفی در committedCampaignIncentives؛ تفکیک بودجه لازم | T07,T13,T39 |
| سهمیه | `apps/api/src/modules/campaigns/campaign-quota.ts:180–340`؛ `campaign-quotas.service.ts` | ظرفیت مشترک محصول؛ رد درخواست مازاد؛ قفل و رزرو موجود؛ سهمیه مستقل و بازگشت جزئی لازم | T09–T12 |
| سفارش/اعتبار | `apps/api/src/modules/orders/orders.service.ts:860–1038`؛ `apps/api/src/modules/wallet/wallet-checkout.service.ts`؛ `purchase-reward-basis.ts` | تخصیص و Quote و Ledger موجود؛ بررسی چند پیشنهاد، مرجوعی و رگرسیون پرداخت لازم | T10–T13 |
| چرخه | `apps/api/src/modules/campaigns/campaigns.service.ts:328–509,762–853`؛ `campaign-landings.service.ts:477–510` | DRAFT-only edit، archive/publish now محدود؛ گذار رکورد واحد؛ قفل مسیر نه تمام جشنواره‌ها | T16–T18 |
| پنل | `apps/admin/src/app/(dashboard)/campaigns/page.tsx`؛ `apps/admin/src/lib/campaigns/festival-wizard.ts`؛ `campaign-product-search.tsx` | مسیر مشترک و فیلترهای موجود؛ ترتیب ویزارد فعلی متفاوت؛ max=50 پیش‌فرض | T19–T27 |
| تم/طراح | `apps/admin/src/components/campaigns/festival-theme-library.tsx`؛ `festival-designer.tsx`؛ `festival-live-preview.tsx` | نسخه‌بندی و آرشیو و Drag & Drop موجود؛ سکشن یکتا و Preview پنجره جدا؛ بازطراحی لازم | T28–T32 |
| نمایش | `apps/storefront/src/components/campaigns/festival-landing.tsx`؛ `festival-products.tsx`؛ `catalog/catalog-product-card.tsx`؛ `layout/storefront-announcement.tsx` | HomepageHero و variant مشترک موجود؛ فیلتر لندینگ و پس‌زمینه متن محاسبه‌شده؛ تکمیل جایگاه‌ها | T33–T36 |
| بازاریابی | `apps/api/src/modules/campaigns/marketing-campaign.ts`؛ `apps/api/src/modules/growth-attribution/campaign-links.service.ts` | رابطه و اعتبارسنجی مقصد و UTM موجود؛ اثبات انتساب تا پرداخت لازم | T14,T15 |
| گزارش | `apps/api/src/modules/campaigns/festival-analytics-query.ts:71–115`؛ `campaign-order-scope.ts`؛ `campaign-operations-center.service.ts` | جمع سطح کل سفارش در فیلتر محصول و scope Quote/Attribution؛ گزارش اقلام مستقل لازم | T37–T40 |
| SEO | `apps/storefront/src/app/(campaigns)/campaigns/[slug]/page.tsx`؛ `apps/api/src/modules/campaigns/campaign-landings.service.ts:541–660,873–898` | noindex اجباری، حذف جشنواره از Sitemap، emptyProducts بعد پایان | T41–T43 |

## ۳. معیار پذیرش و تست تسک‌ها از رودمپ ۰٫۹-R1
این بخش برای ارجاع ماتریس، معیارها و آزمون‌های نسخهٔ ۰٫۹-R1 را بازنشر می‌کند. ترتیب، پیش‌نیاز و وضعیت از سند اصلی خوانده شود.
### MCR-T01 — تثبیت مبنا و گیت رودمپ‌های قبلی
پیش‌نیاز: — | وضعیت پیشنهادی: TODO  
معیار پذیرش: ثبت HEAD و وضعیت درخت کاری، خواندن دستورالعمل‌های مسیر، Tracker و گزارش‌های PF-24/GF-10/مغایرت‌گیری؛ تعیین مبنای شاخه با مجوز مدیر؛ ثبت گیت‌های باز و معیار عدم رگرسیون. هیچ انتشار یا تغییر شاخه خودکار انجام نشود.  
تست: ثبت SHA، وضعیت CI و شواهد محیط نماینده؛ اجرای baseline هدفمند در محیط ایزوله.
ارجاع معنایی پیشنهادی: گیت سراسری یا پیش‌نیاز مشترک؛ همه موارد مرتبط.

### MCR-T02 — ماتریس ردیابی و ممیزی باقیمانده
پیش‌نیاز: T01 | وضعیت ثبت‌شده: DONE  
معیار پذیرش: ممیزی همهٔ ۱۴۲ بند رجیستری مصوب MCR-RS در ۱۶ حوزه و ثبت مسیر و خط، SHA، وضعیت، تسک، معیار، آزمون و مرجع تصمیم برای هر بند. مصرف‌کنندگان بودجه، Quote، Refund، Cache، Attribution و قراردادهای DTO بررسی شوند. بندهای تاریخی با وضعیت منبع مستند در موجودی شناسه‌ها حفظ شوند.  
تست: کنترل تطابق ۱۴۲ بند در رجیستری، دفتر تصمیم‌ها و ماتریس، بررسی شواهد HEAD و آزمون‌های هدفمند، و ثبت تعارض‌های حل‌نشده برای T03.
ارجاع معنایی پیشنهادی: گیت سراسری یا پیش‌نیاز مشترک؛ همه موارد مرتبط.

### MCR-T03 — ثبت قراردادهای جایگزین و نقشه مهاجرت
پیش‌نیاز: T02 | وضعیت پیشنهادی: TODO  
معیار پذیرش: ثبت تعارض‌های D-41، D-43، D-54 و FEST/MAR در DECISIONS؛ تعیین تکلیف مبنای قیمت واقعی، تخصیص چند کمپین، تاریخچه، ارتباط فعالیت‌ها و داده Legacy؛ تصویب قراردادها و برنامه مهاجرت افزایشی و بازگشت.  
تست: نمونه‌های قیمت، سهمیه، پایان، گزارش و داده تاریخی؛ مرور طرح migration و RBAC.
ارجاع معنایی پیشنهادی: گیت سراسری یا پیش‌نیاز مشترک؛ همه موارد مرتبط.

### MCR-T04 — تفکیک نقش‌ها و روابط
پیش‌نیاز: T03 | وضعیت پیشنهادی: TODO  
معیار پذیرش: حفظ مدل مشترک یا توسعه حداقلی آن پس از ممیزی؛ جشنواره بدون تخفیف معتبر، یک جشنواره با چند کمپین فروش، بازاریابی مستقل یا مرتبط؛ ایجاد/انتخاب درجا و حفظ سوابق؛ حذف وابستگی اجباری جشنواره به کانال ورودی.  
تست: Prisma و API؛ روابط معتبر، نبود چرخه/تکرار، استقلال سوابق، دسترسی.
ارجاع معنایی پیشنهادی: MCR-RS01-01, MCR-RS01-02, MCR-RS01-03, MCR-RS01-06, MCR-RS05-06.

### MCR-T05 — مهاجرت سازگار داده و تاریخچه
پیش‌نیاز: T04 | وضعیت پیشنهادی: TODO  
معیار پذیرش: طبقه‌بندی صریح Legacy با داده قابل بازبینی؛ حفظ شناسه و URL، ارتباط سفارش، Quote، نسخه و UTM؛ انتقال قواعد تخفیف قدیمی بدون اجرای دوباره یا مصرف مضاعف؛ رفتار سازگار در دوره گذار.  
تست: نصب تمیز و ارتقا روی PostgreSQL آزمایشی، dry run، مقایسه داده، Retry، طرح بازگشت سازگار.
ارجاع معنایی پیشنهادی: MCR-RS01-06.

### MCR-T06 — قرارداد API و عملیات مشترک
پیش‌نیاز: T05 | وضعیت پیشنهادی: TODO  
معیار پذیرش: DTO و OpenAPI برای نوع فعالیت، ارتباط‌ها، CRUD ایمن و نمای قابل فهم؛ مسیر مشترک و سازگار؛ RBAC در API/BFF، Revision و Audit. اتصال/قطع رابطه بدون حذف آبشاری سابقه.  
تست: contracts:generate، db:validate، typecheck و تست قرارداد/مجوز.
ارجاع معنایی پیشنهادی: MCR-RS01-01, MCR-RS01-04, MCR-RS01-06.

### MCR-T07 — مبنای قیمت و انتخاب پیشنهاد
پیش‌نیاز: T06 | وضعیت پیشنهادی: TODO  
معیار پذیرش: قیمت پایه مستقل محصول/واریانت و قیمت فروش عادی در موتور مشترک؛ درصد و مبلغ روی پایه و انتخاب قیمت معتبر بهتر؛ عدم انباشت خودکار؛ پیشنهاد برابر/ضعیف بدون مصرف بودجه یا سهمیه؛ اولویت پیشرفته مطابق قرارداد مصوب؛ قیمت ثابت اختصاصی نوع مستقل با اعتبارسنجی.  
تست: Unit و Integration: پایه ۵M، عادی ۴.۵M، کمپین ۲۰٪ => ۴M، هزینه اضافه ۰.۵M؛ سناریوهای درصد/مبلغ/بسته/حداقل خرید/ارسال/کوپن.
ارجاع معنایی پیشنهادی: MCR-RS04-04, MCR-RS04-05, MCR-RS04-08, MCR-RS04-15, MCR-RS04-16, MCR-RS11-01, MCR-RS11-02.

### MCR-T08 — قیمت اختصاصی و دامنه محصول
پیش‌نیاز: T07 | وضعیت پیشنهادی: TODO  
معیار پذیرش: انتخاب صریح دامنه ثابت یا پویا؛ پیش‌فرض مستقل برای چندواریانتی؛ تک‌واریانت برابر؛ قیمت ویژه هر واریانت یا خروج صریح؛ سقف اختیاری بودجه/مصرف، سقف مشتری، جلوگیری از قیمت نامعتبر پس از تغییر محصول؛ قواعد عمومی برای واریانت تازه و قواعد اختصاصی نیازمند تعیین.  
تست: تست پیش‌فرض و چندواریانت، قیمت/واریانت تازه، بودجه اختیاری و صفر، شرایط مشتری و تعارض قیمت.
ارجاع معنایی پیشنهادی: MCR-RS04-02, MCR-RS04-05, MCR-RS04-06, MCR-RS04-07, MCR-RS04-08, MCR-RS04-10, MCR-RS04-11, MCR-RS11-07, MCR-RS11-08.

### MCR-T09 — سهمیه محصول و واریانت
پیش‌نیاز: T08 | وضعیت پیشنهادی: TODO  
معیار پذیرش: سهمیه اختیاری مشترک یا مستقل؛ مانده محدود به موجودی واقعی؛ تاریخچه فروش دستی افزایشی و اصلاحی، فقط مصرف سهمیه؛ رزرو/مصرف/آزادسازی اتمیک؛ عدم کاهش زیر تعهدات؛ قفل سازگار با چند کمپین و هشدار کسری.  
تست: PostgreSQL هم‌زمانی، quotaStock، manual sale بدون تغییر موجودی/درآمد، تغییر سهمیه، Retry.
ارجاع معنایی پیشنهادی: MCR-RS04-12, MCR-RS04-13, MCR-RS04-14, MCR-RS11-06.

### MCR-T10 — Quote و محاسبه چند پیشنهاد
پیش‌نیاز: T09 | وضعیت پیشنهادی: TODO  
معیار پذیرش: مقایسه کوپن و خودکار؛ انتخاب بهترین پیشنهاد سازگار در محدوده مجاز بدون stacking خودکار؛ ترکیب ارسال رایگان در صورت مجاز بودن؛ انتساب اقلام و تعدادهای متفاوت به پیشنهاد واقعی؛ خرید مازاد سهمیه با قیمت عادی و تأیید مشتری؛ Quote امضاشده و تغییر قیمت پیش از ثبت نیازمند تأیید.  
تست: تست سبد ترکیبی، دو کمپین، کوپن، کمبود سهمیه، تغییر قیمت و Quote stale، جمع دقیق تومان، تخصیص رندینگ.
ارجاع معنایی پیشنهادی: MCR-RS04-11, MCR-RS04-15, MCR-RS04-16, MCR-RS11-04, MCR-RS13-02.

### MCR-T11 — رزرو و پرداخت و مغایرت‌گیری
پیش‌نیاز: T10 | وضعیت پیشنهادی: TODO  
معیار پذیرش: رزرو موجودی/سهمیه/بودجه در ثبت سفارش با سازوکار فعلی؛ حفظ رزرو معتبر پس از پایان؛ شکست قطعی یک بار آزاد کند، نتیجه مبهم در استعلام بماند؛ پرداخت دیرهنگام طبق مسیر مصوب مغایرت‌گیری، بدون دوباره‌کاری یا اعلان تکراری؛ حفظ Snapshot تاریخی.  
تست: E2E promotion-checkout، campaign-quota، irandargah-reconciliation، retry/callback تکراری، رسید کارت‌به‌کارت، رقابت آخرین واحد.
ارجاع معنایی پیشنهادی: MCR-RS04-14, MCR-RS11-03, MCR-RS11-09, MCR-RS13-05.

### MCR-T12 — لغو، بازپرداخت و رگرسیون قیمت عمومی
پیش‌نیاز: T11 | وضعیت پیشنهادی: TODO  
معیار پذیرش: بازگشت مقدار و بودجه متناظر اقلام واقعاً لغو/بازپرداخت‌شده با تاریخچه و idempotency؛ بازمصرف فقط در کمپین فعال؛ قیمت عمومی قابل خرید و عدم نمایش پیشنهاد منقضی یا غیرقابل خرید، حفظ هدیه‌یاب و ثبت محصول.  
تست: بازپرداخت جزئی/کامل، Refund تکراری، بودجه و سفارش پایان‌یافته؛ Unit/E2E کاتالوگ، PDP، هدیه‌یاب و ثبت محصول.
ارجاع معنایی پیشنهادی: MCR-RS04-14, MCR-RS04-15, MCR-RS11-05, MCR-RS11-08, MCR-RS11-09.

### MCR-T13 — هماهنگی کیف پول و پاداش
پیش‌نیاز: T12 | وضعیت پیشنهادی: TODO  
معیار پذیرش: مصرف اعتبار پیش‌فرض مجاز، محدودیت قابل تنظیم در کمپین؛ سقف بر مبلغ کالاهای واجد شرایط پس از تخفیف بدون ارسال؛ تخصیص اقلام مجاز؛ پاداش خرید خالص پس از اعتبار و قابل غیرفعال‌سازی در کمپین؛ حفظ سیاست معرفی، انقضا، بازپرداخت و کنترل سوءاستفاده موجود؛ بودجه‌ها جدا.  
تست: wallet-checkout و purchase-reward-basis، Referral، سبد مختلط و پرداخت/بازپرداخت، بررسی تمام مصرف‌کنندگان committedCampaignIncentives.
ارجاع معنایی پیشنهادی: MCR-RS13-01, MCR-RS13-02, MCR-RS13-03, MCR-RS13-04, MCR-RS13-05, MCR-RS13-06.

### MCR-T14 — مدیریت ساده بازاریابی
پیش‌نیاز: T06، T13 | وضعیت پیشنهادی: TODO  
معیار پذیرش: فرم ساده تک‌کاناله، هزینه صفر، هدف اختیاری، مقصد معتبر، اتصال اختیاری؛ رفع خطای هزینه پس از بازتولید؛ وضعیت و اقدامات امن، بدون توسعه کانال/اتوماسیون تبلیغاتی جدید.  
تست: API و UI حالت صفر/نبود داده/خطا، مجوز، ارتباط و عدم حذف وابستگی.
ارجاع معنایی پیشنهادی: MCR-RS01-03, MCR-RS05-08, MCR-RS06-01, MCR-RS06-02, MCR-RS06-03, MCR-RS06-04, MCR-RS06-06, MCR-RS14-07.

### MCR-T15 — لینک‌های ردیابی و انتساب
پیش‌نیاز: T14 | وضعیت پیشنهادی: TODO  
معیار پذیرش: استفاده از UTM و شناسه ثابت موجود، ساخت مستقل یا از فعالیت، پیش‌نمایش و کپی، مقصد معتبر؛ حفظ انتساب در پیمایش تا خرید، لینک داخلی جایگزین منبع نشود؛ خرید ناموفق فروش نیست، dedup و بازپرداخت، تفکیک فروش مشمول و منتسب.  
تست: تست Attribution، Checkout، خطا/لغو و بازپرداخت، URL و Canonical؛ بررسی داده ناقص.
ارجاع معنایی پیشنهادی: MCR-RS01-04, MCR-RS05-08, MCR-RS07-01, MCR-RS07-02, MCR-RS07-03, MCR-RS07-04, MCR-RS07-05, MCR-RS15-05.

### MCR-T16 — چرخه عمر مشترک و زمان
پیش‌نیاز: T12، T15 | وضعیت پیشنهادی: TODO  
معیار پذیرش: استفاده از DRAFT/APPROVED/SCHEDULED/ACTIVE/PAUSED/ENDED و archivedAt؛ انتشار فوری/زمان‌دار با مجوز و اعتبارسنجی؛ فقط یک جشنواره هم‌زمان حتی با Slug متفاوت، کنترل تراکنشی تداخل؛ تهران/تقویم شمسی و UTC؛ بازیابی پس از اختلال.  
تست: campaign-lifecycle، مرز زمان و هم‌زمانی انتشار، زمان‌بندی پس از Restart؛ وضعیت قبل/بعد.
ارجاع معنایی پیشنهادی: MCR-RS01-05, MCR-RS10-14, MCR-RS12-01, MCR-RS12-02, MCR-RS12-08.

### MCR-T17 — توقف، پایان و ازسرگیری هماهنگ
پیش‌نیاز: T16 | وضعیت پیشنهادی: TODO  
معیار پذیرش: توقف/پایان فعالیت‌های متصل، ازسرگیری فقط موارد متوقف به علت جشنواره و معتبر از نظر زمان؛ عدم اثر روی مستقل‌ها؛ پایان ثابت، تمدید پیش از پایان با بررسی تداخل و ارتباط‌ها؛ رزرو معتبر محفوظ.  
تست: گراف فعالیت‌ها، پایان دستی/خودکار، توقف مستقل قبل از توقف جشنواره، پرداخت با رزرو.
ارجاع معنایی پیشنهادی: MCR-RS01-05, MCR-RS10-14, MCR-RS12-03, MCR-RS12-04.

### MCR-T18 — نسخه، ویرایش فعال و عملیات امن
پیش‌نیاز: T17 | وضعیت پیشنهادی: TODO  
معیار پذیرش: ویرایش فعال پس از اعتبارسنجی/تأیید، Snapshot و تاریخچه قبل/بعد؛ تکثیر پیش‌نویس بدون سفارش/آمار/مصرف؛ حذف فقط پیش‌نویس بدون سابقه یا وابستگی مؤثر؛ بایگانی مجاز و عدم فعال‌سازی مجدد پایان‌یافته؛ قرارداد Gate انتشار برای UI بعدی.  
تست: Revision conflict، RBAC، حذف/بایگانی/تکثیر، حفظ لینک و سوابق، تست حالت‌های زمانی و Preview.
ارجاع معنایی پیشنهادی: MCR-RS04-21, MCR-RS05-10, MCR-RS06-05, MCR-RS12-05, MCR-RS12-06, MCR-RS12-09, MCR-RS14-06.

### MCR-T19 — سایدبار و مسیرهای مستقل
پیش‌نیاز: T18 | وضعیت پیشنهادی: TODO  
معیار پذیرش: شش ورودی مستقل بازاریابی و کمپین‌ها: نمای کلی، جشنواره‌ها، کمپین‌های فروش، کمپین‌های بازاریابی، لینک‌های ردیابی، گزارش‌ها؛ Breadcrumb و تب محلی، حذف ناوبری تکراری، حفظ لینک‌های قبلی معتبر.  
تست: Admin routing/BFF، RBAC، RTL، Back/Forward، active sidebar.
ارجاع معنایی پیشنهادی: MCR-RS02-01, MCR-RS02-02, MCR-RS02-03, MCR-RS02-06.

### MCR-T20 — فهرست‌های مدیریت و عملیات
پیش‌نیاز: T19 | وضعیت پیشنهادی: TODO  
معیار پذیرش: جدول مشترک، نام قابل کلیک، جست‌وجو/فیلتر وضعیت و تاریخ، صفحه‌بندی؛ عملیات متناسب با وضعیت، خطا و Empty state، حذف/ویرایش/تکثیر امن؛ تاریخچه فارسی بدون UUID/JSON خام.  
تست: Admin tests، pagination، مجوز، کلیک و عملیات هر وضعیت، رابط ۳۲۰ تا ۱۴۴۰.
ارجاع معنایی پیشنهادی: MCR-RS02-05, MCR-RS04-17, MCR-RS04-21, MCR-RS05-10, MCR-RS06-05, MCR-RS12-07.

### MCR-T21 — نمای کلی بازاریابی
پیش‌نیاز: T20 | وضعیت پیشنهادی: TODO  
معیار پذیرش: KPI ضروری با پیش‌فرض ۳۰ روز، بازه‌های آماده و دلخواه، تقویم هفته/ماه، فعالیت‌های مرتبط، هشدار اولویت‌دار، نمودار فروش و هزینه، اخیراً پایان‌یافته؛ صفر از نبود داده جدا، استفاده از گزارش موجود.  
تست: داده ساختگی سازگار، فیلتر و عدم دوباره‌شماری، خطا/صفر/نبود داده و واکنش‌گرایی.
ارجاع معنایی پیشنهادی: MCR-RS02-04, MCR-RS03-01, MCR-RS03-02, MCR-RS03-03, MCR-RS03-04, MCR-RS03-05, MCR-RS03-06.

### MCR-T22 — ویزارد شش‌مرحله‌ای و انتخاب محصولات
پیش‌نیاز: T20، T08 | وضعیت پیشنهادی: TODO  
معیار پذیرش: ویزارد ساده با ذخیره پیش‌نویس و ادامه؛ عدم پیش‌فرض همه محصولات؛ انتخاب دستی، دسته یا همه صریح؛ ثابت/پویا؛ جست‌وجو صفحه‌بندی سرور و حذف سقف ۵۰ غیرضروری با محدودیت منطقی درخواست؛ تصویر و قیمت/موجودی/واریانت.  
تست: پیش‌نویس/بازگشت/خروج، ۶۰۰۰ محصول ساختگی، حفظ انتخاب و فیلتر، خطا و مجوز.
ارجاع معنایی پیشنهادی: MCR-RS04-01, MCR-RS04-02, MCR-RS04-03.

شواهد پیاده‌سازی و آزمون این سه بند پس از ممیزی مبنا در [گزارش MCR-T22](../../execution/reports/MCR-T22.md) ثبت شده‌اند.

### MCR-T23 — فرم قیمت، شرایط و سهمیه
پیش‌نیاز: T22، T12، T13 | وضعیت پیشنهادی: TODO  
معیار پذیرش: تنظیم تمام انواع تخفیف از موتور واحد، قیمت ویژه پیش‌فرض و واریانت، پیش‌نمایش گروهی و اصلاح دستی؛ محدودیت بودجه/سهمیه/مشتری، فروش دستی، شرایط باشگاه و نمایش شفاف قیمت مشروط.  
تست: API/UI price preview، اعتبارسنجی گروهی، تک/چندواریانت، شرایط کوپن، بودجه و سهمیه.
ارجاع معنایی پیشنهادی: MCR-RS04-04, MCR-RS04-05, MCR-RS04-06, MCR-RS04-07, MCR-RS04-09, MCR-RS04-10, MCR-RS04-11, MCR-RS04-12.

شواهد پیاده‌سازی و آزمون این بندها پس از ممیزی مبنا در [گزارش MCR-T23](../../execution/reports/MCR-T23.md) ثبت شده‌اند.

### MCR-T24 — بازبینی و انتشار کمپین فروش
پیش‌نیاز: T23، T18 | وضعیت پیشنهادی: TODO  
معیار پذیرش: خلاصه کامل، چک‌لیست خطا/هشدار، پیش‌نمایش و پرش به ویرایش، انتشار فوری یا زمان‌دار؛ صفحه عمومی کاتالوگ اختیاری با قیمت معتبر، عنوان/توضیح/Slug؛ پس از انتشار ورود به مدیریت مستقل.  
تست: انتشار نامعتبر رد، تداخل، لینک عمومی اختیاری و شرایط تخفیف، ثبت تاریخچه.
ارجاع معنایی پیشنهادی: MCR-RS04-16, MCR-RS04-17, MCR-RS04-18, MCR-RS04-19, MCR-RS04-22.

شواهد پیاده‌سازی و آزمون بخش‌های این بندها که در دامنهٔ این تسک هستند، پس از ممیزی مبنا در [گزارش MCR-T24](../../execution/reports/MCR-T24.md) ثبت شده‌اند.

### MCR-T25 — ویزارد هشت‌مرحله‌ای جشنواره
پیش‌نیاز: T24، T18 | وضعیت پیشنهادی: TODO  
معیار پذیرش: ترتیب اطلاعات و تاریخ، محصولات، شرایط فروش، تم، طراحی لندینگ، جایگاه‌ها، بازاریابی اختیاری، بازبینی و انتشار؛ ذخیره/ادامه، هشدار خروج، نام داخلی و عنوان عمومی، Slug واحد؛ عدم تکرار فیلد.  
تست: مسیر رفت/برگشت، ذخیره پیش‌نویس، خطا و اعتبارسنجی هر مرحله، RTL و دسترسی.
ارجاع معنایی پیشنهادی: MCR-RS05-01, MCR-RS05-02, MCR-RS05-03.

شواهد پیاده‌سازی و آزمون این بندها پس از ممیزی مبنا در [گزارش MCR-T25](../../execution/reports/MCR-T25.md) ثبت شده‌اند.

### MCR-T26 — عضویت محصولات و اتصال پیشنهادها
پیش‌نیاز: T25 | وضعیت پیشنهادی: TODO  
معیار پذیرش: همه/دستی/قواعد/مجموعه موجود، گروه‌های ثابت یا پویا و استثناها؛ سیاست OOS؛ تخفیف فقط زیرمجموعه واجد شرایط؛ ساخت/انتخاب چند کمپین درجا، جشنواره بدون تخفیف و بازاریابی اختیاری؛ هشدار ناسازگاری و عدم بودجه موازی.  
تست: تست دامنه/گروه، رابطه و هم‌پوشانی، جشنواره بدون فروش، جداسازی هزینه و سهمیه.
ارجاع معنایی پیشنهادی: MCR-RS01-02, MCR-RS01-03, MCR-RS05-04, MCR-RS05-05, MCR-RS05-06, MCR-RS05-07, MCR-RS05-08.

شواهد پیاده‌سازی و آزمون بخش‌های این بندها که در دامنهٔ این تسک هستند، پس از ممیزی مبنا در [گزارش MCR-T26](../../execution/reports/MCR-T26.md) ثبت شده‌اند.

### MCR-T27 — هماهنگی مراحل نمایش و بازبینی
پیش‌نیاز: T26 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T27.md)  
معیار پذیرش: قرارداد اتصال به تم و Designer مشترک و جایگاه‌ها؛ در مراحل P06 تا P08 همان فرم‌ها تکمیل شوند؛ بازبینی نهایی و Gate تمام تنظیمات، بدون اجبار مدیر به رفتن به ماژول دیگر؛ تکثیر امن.  
تست: تست گردش و اتصال فرم‌ها پس از P08؛ بازبینی/انتشار و عدم تکرار اطلاعات.
ارجاع معنایی پیشنهادی: MCR-RS05-09, MCR-RS05-10.

شواهد پیاده‌سازی مدیریت تب‌دار، بازبینی و تکثیر جشنواره پس از ممیزی مبنا در [گزارش MCR-T27](../../execution/reports/MCR-T27.md) ثبت شده‌اند.

### MCR-T28 — کتابخانه تصویری و نسخه‌بندی
پیش‌نیاز: T27 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T28.md)  
معیار پذیرش: حفظ چهار تم آماده محافظت‌شده و تم سفارشی؛ پیش‌فرض خنثی؛ کارت تصویری، انتخاب/تکثیر، نسخه مستقل و آرشیو امن؛ تغییر نسخه تم روی جشنواره‌های قبلی خودکار اعمال نشود.  
تست: دو جشنواره با یک تم، Snapshot، نسخه، آرشیو/حذف امن و رگرسیون تم قدیمی.
ارجاع معنایی پیشنهادی: MCR-RS02-03, MCR-RS08-01, MCR-RS08-04, MCR-RS08-05, MCR-RS08-06.

شواهد کارت‌های تصویری، پیش‌فرض خنثی، انتخاب نسخه و قواعد بایگانی و حذف پس از ممیزی مبنا در [گزارش MCR-T28](../../execution/reports/MCR-T28.md) ثبت شده‌اند.

### MCR-T29 — ویرایشگر مشترک تم
پیش‌نیاز: T28 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T29.md)  
معیار پذیرش: پالت اصلی و تنظیمات پیشرفته کارت/Badge/قیمت/سهمیه/حرکت/فاصله؛ پیش‌نمایش موبایل و دسکتاپ و تمام‌صفحه؛ ذخیره نسخه اختصاصی یا تم جدید صریح؛ هشدار کنتراست و رد ترکیب خطرناک؛ بدون CSS آزاد.  
تست: UI FES-UI-07/08، contrast و keyboard، عدم سرایت رنگ پنل، snapshot و reset.
ارجاع معنایی پیشنهادی: MCR-RS08-02, MCR-RS08-03, MCR-RS08-07.

شواهد ویرایشگر مشترک، پیش‌نمایش، ذخیرهٔ مستقل و کنترل کنتراست پس از ممیزی مبنا در [گزارش MCR-T29](../../execution/reports/MCR-T29.md) ثبت شده‌اند.

### MCR-T30 — سه ستون و کتابخانه سکشن‌ها
پیش‌نیاز: T29 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T30.md)  
معیار پذیرش: فهرست راست، پیش‌نمایش مرکز، تنظیمات چپ؛ تمام‌صفحه و پنل جمع‌شونده؛ کتابخانه تصویری، حفظ سکشن معتبر، جابه‌جایی Drag & Drop و دکمه، تکثیر در صورت مجاز بودن با شناسه پایدار، حذف/فعال/غیرفعال.  
تست: ماکاپ FES-UI-06، بازترتیب و تغییر اندازه، دسترسی keyboard، داده قدیمی و سازگاری نسخه.
ارجاع معنایی پیشنهادی: MCR-RS09-01, MCR-RS09-02, MCR-RS09-09.

شواهد طراح سه‌ستونه، کتابخانهٔ تصویری، ترتیب و سازگاری شناسهٔ بخش‌ها پس از ممیزی مبنا در [گزارش MCR-T30](../../execution/reports/MCR-T30.md) ثبت شده‌اند.

### MCR-T31 — تنظیمات رسانه و محتوای سکشن
پیش‌نیاز: T30 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T31.md)  
معیار پذیرش: تصاویر مستقل موبایل/دسکتاپ، ابعاد/برش/Alt و fallback ثابت؛ CTA معتبر و anchor، مسیر دستی پیشرفته؛ زمان‌بندی ارثی یا مستقل؛ تایمر پایان جشنواره/کمپین مرتبط/زمان معتبر؛ منابع مشترک و گروه‌ها، پرفروش فقط با داده معتبر، هشدار و حذف سکشن خالی؛ همه محصولات پیش‌فرض فعال، خاموش فقط با مسیر جایگزین.  
تست: سکشن‌ها و منابع کامل، CTA و زمان مرزی، آپلود و خالی، حذف/تکثیر، اعتبارسنجی.
ارجاع معنایی پیشنهادی: MCR-RS09-04, MCR-RS09-05, MCR-RS09-06, MCR-RS09-07, MCR-RS09-08, MCR-RS09-09.

شواهد تنظیم رسانه و برش، اعتبارسنجی مقصد و تایمر، منابع محصول، هشدار دادهٔ خالی و مسیر جایگزین خرید پس از ممیزی مبنا در [گزارش MCR-T31](../../execution/reports/MCR-T31.md) ثبت شده‌اند.

### MCR-T32 — پیش‌نمایش زنده امن و واقعی
پیش‌نیاز: T31 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T32.md)  
معیار پذیرش: استفاده از Renderer فروشگاه، تغییرات ذخیره‌نشده، انتخاب سکشن در Preview، موبایل/تبلت/دسکتاپ/تمام‌صفحه، قبل/فعال/پایان؛ ابتدا رفتار فعلی Preview در داده خالی بررسی شود؛ بدون انتشار، Analytics عمومی، خرید و سهمیه.  
تست: Origin/nonce و RBAC، no-store/noindex، حالت خالی و خطا، debounce و تغییر عرض، جداسازی نسخه.
ارجاع معنایی پیشنهادی: MCR-RS09-03, MCR-RS09-10, MCR-RS12-09.

شواهد اتصال پنجره، انتخاب دوطرفهٔ سکشن، حالت‌های زمان و داده، محافظت از دادهٔ پیش‌نویس و جداسازی نسخه پس از ممیزی مبنا در [گزارش MCR-T32](../../execution/reports/MCR-T32.md) ثبت شده‌اند.

### MCR-T33 — لندینگ موبایل و دسکتاپ
پیش‌نیاز: T32، T12 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T33.md)  
معیار پذیرش: پیاده‌سازی چیدمان تأییدشده با هدر/فوتر اصلی، هیرو مشترک HomepageHero، سکشن‌های آماده مدرن و تنظیمات محدود؛ حذف کامل نوار فیلتر لندینگ، بارگذاری تدریجی و مسیر HTML قابل خزش، عدم CSS موازی.  
تست: FES-UI-01/02/03، ۳۲۰/۳۹۰/۷۶۸/۱۴۴۰، pagination و دسترسی فوتر، Reduced Motion.
ارجاع معنایی پیشنهادی: MCR-RS10-05, MCR-RS10-06, MCR-RS10-11, MCR-RS10-15, MCR-RS16-04.

شواهد چیدمان واکنش‌گرا، اسلایدر و شمارش معکوس مشترک، گروه‌های مدیریتی، بارگذاری تدریجی و صفحه‌بندی HTML پس از ممیزی مبنا در [گزارش MCR-T33](../../execution/reports/MCR-T33.md) ثبت شده‌اند.

### MCR-T34 — کارت محصول و صفحه محصول
پیش‌نیاز: T33 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T34.md)  
معیار پذیرش: Variant festival فقط داخل لندینگ، کارت عادی و gift بدون تم جشنواره؛ رفتار، Hover، تصویر دوم، علاقه‌مندی و انیمیشن اصلی، قیمت و سهمیه معتبر؛ بخش فشرده پیشنهاد و تایمر اختیاری در PDP، ناموجود و سهمیه تمام، نمایش شرط بدون قیمت قطعی.  
تست: FES-UI-04، مقایسه default/festival/gift، variant price، OOS، quota و موبایل/کیبورد.
ارجاع معنایی پیشنهادی: MCR-RS10-08, MCR-RS10-09, MCR-RS10-10, MCR-RS10-16.

شواهد مرز تم کارت، تصویر دوم، قیمت و سهمیهٔ واریانت، خرید عادی پس از اتمام سهمیه و شمارش معکوس اختیاری پس از ممیزی مبنا در [گزارش MCR-T34](../../execution/reports/MCR-T34.md) ثبت شده‌اند.

### MCR-T35 — جایگاه‌ها و اسلایدر مستقل خانه
پیش‌نیاز: T33 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T35.md)  
معیار پذیرش: کنترل مستقل از ویزارد با ارث‌بری تم و override محدود؛ بنر محصول/دسته/کاتالوگ، منو، اعلان، CTA و تنظیم رنگ/Opacity یا حذف پس‌زمینه نوشته؛ بنر مستقل جشنواره در اسلایدر اصلی Homepage با موقعیت قابل تعیین، جدا از اسلایدر لندینگ؛ عدم بازگرداندن ردیف مستقل قدیمی.  
تست: FES-UI-03/05، جایگاه و ترتیب اسلاید، رسانه موبایل/دسکتاپ، نبود تداخل و پایان.
ارجاع معنایی پیشنهادی: MCR-RS10-01, MCR-RS10-02, MCR-RS10-03, MCR-RS10-04, MCR-RS10-05, MCR-RS10-06, MCR-RS10-07, MCR-RS10-15.

شواهد تنظیم و زمان‌بندی مستقل جایگاه‌ها، جایگاه اسلاید در خانه، رسانهٔ واکنش‌گرا، استقلال لندینگ، پیش‌نمایش خصوصی و مهاجرت افزایشی پس از ممیزی مبنا در [گزارش MCR-T35](../../execution/reports/MCR-T35.md) ثبت شده‌اند.

### MCR-T36 — پذیرش تجربه عمومی و سبد
پیش‌نیاز: T34، T35، T27 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T36.md)  
معیار پذیرش: قیمت پایه، تخفیف و مبلغ نهایی هر ردیف و خلاصه سبد؛ شرط و مازاد سهمیه شفاف؛ کاتالوگ عادی فیلتر قیمت معتبر و واریانت، تم فقط در لندینگ؛ پایان/توقف حذف نمایش منقضی و حفظ لینک و تجربه عادی؛ تکمیل اتصال Wizard.  
تست: E2E خرید، هدیه‌یاب، صفحه محصول، سبد، پایان، تاریخچه مرورگر و ۹ مرجع مرتبط.
ارجاع معنایی پیشنهادی: MCR-RS10-12, MCR-RS10-13, MCR-RS11-04.

شواهد قیمت عادی واریانت منطبق، قیمت و شرط هر ردیف سبد و Checkout، تأیید وابسته به Quote، پایان و توقف، تاریخچهٔ مرورگر و اتصال گردش انتشار در [گزارش MCR-T36](../../execution/reports/MCR-T36.md) ثبت شده‌اند.

### MCR-T37 — مرکز عملیات اختصاصی
پیش‌نیاز: T36، T21 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T37.md)  
معیار پذیرش: تب پیش‌فرض نمای کلی، محیط مستقل از ویزارد؛ مدیریت کمپین متصل درجا با سرویس مشترک، محصولات/واریانت و عملیات گروهی، طراحی و انتشار، سفارش/بازاریابی/تاریخچه، اقدامات حساس با تأیید و مجوز؛ فعالیت پایان‌یافته خوانا.  
تست: ماکاپ FES-UI-09، عملیات و RBAC، جدول و Pagination، حفظ سوابق و لینک سفارش اصلی.
ارجاع معنایی پیشنهادی: MCR-RS02-05, MCR-RS04-19, MCR-RS05-09, MCR-RS14-01, MCR-RS14-02, MCR-RS14-03, MCR-RS14-05, MCR-RS14-06, MCR-RS14-07.

شواهد پیاده‌سازی در ۲۰۲۶-۱۲-۱۹ شامل مسیر مستقیم مدیریت و نمای پیش‌فرض (`MCR-RS14-01`، `MCR-RS14-02`)، جست‌وجو و صفحه‌بندی عضو و واریانت به‌همراه ثبت گروهی سهمیهٔ پیشنهاد متصل (`MCR-RS14-03`، `MCR-RS14-06`)، جدول سفارش با پیوند به رکورد اصلی (`MCR-RS14-05`) و ناوبری گزارش، بازاریابی و انتشار (`MCR-RS14-07`) است. تجمیع مبلغ اقلام برای `MCR-T39` باقی است. [گزارش MCR-T37](../../execution/reports/MCR-T37.md)

### MCR-T38 — هشدار و تازگی داده
پیش‌نیاز: T37 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T38.md)  
معیار پذیرش: هشدار بحرانی/تجاری/اطلاعی فارسی با زمان، مسیر رفع، جلوگیری از تکرار، آستانه تجاری محدود قابل تنظیم؛ refresh سبک و دستی، آخرین دریافت موفق، خطا و داده stale؛ اتصال به سرویس هشدار و مغایرت فعلی بدون موتور موازی.  
تست: آستانه و مانده، خطای API، عدم حذف هشدار حل‌نشده، تست سطح بار و رگرسیون پرداخت.
ارجاع معنایی پیشنهادی: MCR-RS03-04, MCR-RS14-04, MCR-RS14-08.

شواهد پیاده‌سازی در ۲۰۲۶-۱۲-۱۹ شامل هشدار اولویت‌دار با پیوند اقدام، حفظ آخرین پاسخ موفق در خطای دریافت، آستانهٔ محدود و خلاصهٔ فقط‌خواندنی از وضعیت‌های موجود سفارش، سهمیه، بودجه و انتشار است. [گزارش MCR-T38](../../execution/reports/MCR-T38.md)

### MCR-T39 — محاسبات گزارش و انتساب اقلام
پیش‌نیاز: T37، T15 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T39.md)  
معیار پذیرش: فروش اقلام عضو، فروش دارای پیشنهاد، فروش منتسب و فروش کل سفارش جدا؛ dedup شناسه سفارش، تخصیص اقلام/واریانت/دسته بدون جمع مضاعف، تخفیف عادی/اضافه/ارسال، کیف پول/پاداش/وصول/بازپرداخت تفکیک؛ فروش دستی فقط سهمیه؛ حفظ بازپرداخت تاریخی با تاریخ اصلاح؛ سود فقط با داده معتبر مالی.  
تست: SQL fixture: سبد ۳M جشنواره + ۲M خارج؛ دو کمپین، چند دسته، بازپرداخت جزئی/بعد پایان، missing cost، zero vs missing.
ارجاع معنایی پیشنهادی: MCR-RS03-06, MCR-RS04-20, MCR-RS05-07, MCR-RS07-04, MCR-RS11-02, MCR-RS13-06, MCR-RS14-05, MCR-RS15-02, MCR-RS15-03, MCR-RS15-04, MCR-RS15-07, MCR-RS15-08.

شواهد پیاده‌سازی در ۲۰۲۶-۱۲-۱۹ شامل تفکیک اقلام عضو، دارای پیشنهاد، منتسب و کل سفارش، تخصیص یکتای دسته، گزارش واریانت، اصلاح مالی به تاریخ وقوع و نمایش دادهٔ ناموجود است. [گزارش MCR-T39](../../execution/reports/MCR-T39.md)

### MCR-T40 — گزارش مدیریتی و مقایسه و خروجی
پیش‌نیاز: T39، T38 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T40.md)  
معیار پذیرش: خلاصه KPI، روند، محصول/واریانت/دسته با مرتب‌سازی، سهمیه/بودجه، مشتری جدید/قبلی، قیف و CAC/ROAS فقط با داده منطبق؛ مقایسه فعالیت‌ها و فروش روزانه، بازه پیش‌فرض شروع تا امروز/پایان، خروجی Excel یا CSV با فیلتر/مجوز، حفظ UI بازاریابی بدون گسترش غیرضروری.  
تست: تطبیق Export با فیلتر و UI، داده ناقص، تقسیم بر صفر، بازه تهران، بار و Query Plan.
ارجاع معنایی پیشنهادی: MCR-RS02-06, MCR-RS04-20, MCR-RS15-01, MCR-RS15-02, MCR-RS15-05, MCR-RS15-06.

شاهد تکمیلی T40 در ۲۰۲۶-۱۲-۱۹ شامل خروجی CSV و بازهٔ تهران برای `MCR-RS15-01`، مرتب‌سازی واریانت و ماندهٔ سهمیه برای `MCR-RS15-02`، قیف ثبت‌شده و تفکیک مشتری بر مبنای خرید برای `MCR-RS15-05` و مقایسهٔ روزانه و نرمال‌شده برای `MCR-RS15-06` است. تفکیک بازدیدکنندگان به جدید و بازگشتی به هویت معتبر بازدید نیاز دارد. [گزارش MCR-T40](../../execution/reports/MCR-T40.md)

### MCR-T41 — URL، Metadata و چرخه صفحه عمومی
پیش‌نیاز: T36، T18 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T41.md)  
معیار پذیرش: URL ثابت برای دوره‌های تکراری با سوابق مستقل؛ صفحه معرفی اختیاری قبل از شروع بدون تخفیف زودهنگام؛ Index/Noindex هوشمند، SEO title/meta/اشتراک، Canonical/Sitemap/UTM خودکار؛ تغییر Slug با 301 مرتبط، پیش‌نویس خصوصی، حذف بی‌جایگزین 404/410؛ عدم تغییر URL محصول.  
تست: HTTP، HTML canonical/robots/JSON-LD، Sitemap، UTM و صفحه‌بندی، redirect chain، حفاظت preview.
ارجاع معنایی پیشنهادی: MCR-RS04-22, MCR-RS05-03, MCR-RS07-05, MCR-RS16-01, MCR-RS16-02, MCR-RS16-03, MCR-RS16-04.

شاهد تکمیلی T41 در ۲۰۲۶-۱۲-۱۹ شامل اولویت دورهٔ فعال و پیش‌معرفی زمان‌بندی‌شده برای `MCR-RS16-01`، تنظیم سئو و سیاست مشترک robots و Sitemap برای `MCR-RS16-02`، انتقال ۳۰۱ تک‌مرحله‌ای با UTM و JSON-LD مجموعه برای `MCR-RS16-03` و حفظ پیوند صفحه‌بندی و Canonical آن برای `MCR-RS16-04` است. [گزارش MCR-T41](../../execution/reports/MCR-T41.md)

### MCR-T42 — محصولات به‌روز در صفحه پایان‌یافته
پیش‌نیاز: T41 | وضعیت ثبت‌شده: DONE | [گزارش و شواهد آزمون](../../execution/reports/MCR-T42.md)  
معیار پذیرش: مرجع عضویت آخرین نسخه منتشرشده یا سیاست مصوب با حفظ سابقه؛ کاتالوگ روز برای قیمت/موجودی/خرید، عدم پیشنهاد و سهمیه منقضی، حذف غیرفعال/حذف‌شده و رعایت OOS؛ مخفی سکشن تجاری نامعتبر؛ کارت عادی، پیام پایان و مسیر جایگزین؛ بایگانی داخلی نباید ناخواسته URL عمومی مفید را حذف کند.  
تست: پایان/توقف و بایگانی، محصول حذف/ناموجود، تخفیف مستقل جدید، صفحه‌بندی تاریخی، no stale discount.
ارجاع معنایی پیشنهادی: MCR-RS16-07, MCR-RS16-08.

شاهد تکمیلی T42 در ۲۰۲۶-۱۲-۱۹ برای `MCR-RS16-07` ثبت شناسهٔ اعضای نسخهٔ منتشرشده و خواندن قیمت و موجودی جاری و برای `MCR-RS16-08` حذف اقلام غیرفعال، پایداری نشانی پس از بایگانی، پیشنهاد مستقل جاری و مسیر جایگزین کاتالوگ است. [گزارش MCR-T42](../../execution/reports/MCR-T42.md)

### MCR-T43 — کش هدفمند و کارایی
پیش‌نیاز: T42، T40 | وضعیت ثبت‌شده: IN_REVIEW | [گزارش و شواهد آزمون](../../execution/reports/MCR-T43.md)  
معیار پذیرش: به‌روزرسانی هدفمند قیمت/جایگاه/لندینگ/کاتالوگ با چرخه و تغییر؛ اعتبارسنجی مستقل سرور؛ LCP/INP/CLS هدف مطلوب، تصاویر مناسب دستگاه و اولویت هیرو، Lazy، fallback و تایمر سبک، عدم درخواست تکراری/JS اضافی؛ مقایسه Production Build با baseline.  
تست: Lighthouse/trace محلی و موبایل/دسکتاپ، Query Plan، بار چند هزار محصول، کش هنگام پایان؛ داده میدانی CWV پس از انتشار در صورت کافی بودن.
ارجاع معنایی پیشنهادی: MCR-RS16-04, MCR-RS16-05, MCR-RS16-06.

شاهد تکمیلی T43 در ۲۰۲۶-۱۲-۱۹ برای `MCR-RS16-04` شامل صفحه‌بندی HTML و پیمایش افزایشی با Canonical معتبر، برای `MCR-RS16-05` شامل یک خواندن سربرگ، تازه‌سازی هنگام پایان، تصویر متناسب دستگاه، بررسی قیمت و موجودی در سرور و رگرسیون راهنمای هدیه، و برای `MCR-RS16-06` شامل trace آزمایشگاهی دو Production Build و آزمون بار PostgreSQL است. سنجش میدانی p75 به دادهٔ کافی پس از انتشار وابسته است. [گزارش MCR-T43](../../execution/reports/MCR-T43.md)

### MCR-T44 — پذیرش یکپارچه و رگرسیون
پیش‌نیاز: T43، T40، T13، T18 | وضعیت پیشنهادی: TODO  
معیار پذیرش: تطبیق تمام ۱۴۲ بند رجیستری مصوب MCR-RS در ماتریس با شاهد، ۹ ماکاپ و Design System. تست end-to-end تمام مسیرها، بررسی دادهٔ قدیمی و قابلیت‌های سالم، ثبت نقص و رفع آن پیش از پذیرش الزامی است. برای هر بند شاهد معتبر پذیرش ثبت شود.  
تست: verify:seo-release، test:critical، E2E API PostgreSQL و مرورگر، تست حساس و رگرسیون GF/PF/پرداخت، RBAC و دسترسی.
ارجاع معنایی پیشنهادی: گیت سراسری یا پیش‌نیاز مشترک؛ همه موارد مرتبط.

### MCR-T45 — تمرین مهاجرت، staging و بازگشت
پیش‌نیاز: T44 | وضعیت پیشنهادی: TODO  
معیار پذیرش: تمرین نصب/ارتقا، Backup و Restore مجاز، staging نماینده با روش ارسال و درگاه sandbox، تست پرداخت/استعلام/اعلان، SHA و ایمیج و محیط ثبت شوند؛ بازگشت برنامه سازگار و عدم Restore کورکورانه دیتابیس به دلیل سفارش‌های بعد Backup.  
تست: CI کاندید و شواهد Staging، smoke، reconciliation، بازیابی، Migration review؛ گیت مدیر.
ارجاع معنایی پیشنهادی: گیت سراسری یا پیش‌نیاز مشترک؛ همه موارد مرتبط.

### MCR-T46 — بستن رودمپ و گیت انتشار
پیش‌نیاز: T45 | وضعیت پیشنهادی: TODO  
معیار پذیرش: گزارش نهایی، Tracker و تصمیم‌ها، ریسک‌های باز، چک‌لیست و برنامه پایش پس از انتشار؛ هر اقدام Production/merge/deploy صرفاً با مجوز صریح مدیر؛ پس از انتشار مجاز، Smoke، پرداخت و قیمت و URL، سنجش CWV با داده کافی.  
تست: پذیرش مدیر، ثبت شواهد و SHA، Runbook و پایش خطا؛ بدون ادعای انتشار در این سند.
ارجاع معنایی پیشنهادی: گیت سراسری یا پیش‌نیاز مشترک؛ همه موارد مرتبط.

## ۴. موجودی شناسه‌های تاریخی — تکمیل نشده
این جدول فقط ۴۲۴ شناسه و بازه موضوعی را ثبت می‌کند. ستون متن دقیق و نگاشت فردی عمداً `—` است. هیچ‌یک به‌صورت عین متن بازیابی نشده است. Codex می‌تواند بعد بازیابی منبع دقیق ردیف را تکمیل کند؛ نباید فقط براساس بازه، تسک یا متن قطعی برای شماره خاص بنویسد.
| شناسه تاریخی | مرحله/بازه گروهی | متن اصلی | نگاشت فردی | وضعیت منبع |
|---|---|---|---|---|
| MCR-001 | 01 | — | — | SOURCE_MISSING |
| MCR-002 | 01 | — | — | SOURCE_MISSING |
| MCR-003 | 01 | — | — | SOURCE_MISSING |
| MCR-004 | 01 | — | — | SOURCE_MISSING |
| MCR-005 | 01 | — | — | SOURCE_MISSING |
| MCR-006 | 01 | — | — | SOURCE_MISSING |
| MCR-007 | 01 | — | — | SOURCE_MISSING |
| MCR-008 | 01 | — | — | SOURCE_MISSING |
| MCR-009 | 01 | — | — | SOURCE_MISSING |
| MCR-010 | 01 | — | — | SOURCE_MISSING |
| MCR-011 | 01 | — | — | SOURCE_MISSING |
| MCR-012 | 01 | — | — | SOURCE_MISSING |
| MCR-013 | 01 | — | — | SOURCE_MISSING |
| MCR-014 | 01 | — | — | SOURCE_MISSING |
| MCR-015 | 01 | — | — | SOURCE_MISSING |
| MCR-016 | 01 | — | — | SOURCE_MISSING |
| MCR-017 | 01 | — | — | SOURCE_MISSING |
| MCR-018 | 01 | — | — | SOURCE_MISSING |
| MCR-019 | 01 | — | — | SOURCE_MISSING |
| MCR-020 | 01 | — | — | SOURCE_MISSING |
| MCR-021 | 01 | — | — | SOURCE_MISSING |
| MCR-022 | 01 | — | — | SOURCE_MISSING |
| MCR-023 | 01 | — | — | SOURCE_MISSING |
| MCR-024 | 01 | — | — | SOURCE_MISSING |
| MCR-025 | 01 | — | — | SOURCE_MISSING |
| MCR-026 | 01 | — | — | SOURCE_MISSING |
| MCR-027 | 01 | — | — | SOURCE_MISSING |
| MCR-028 | 01 | — | — | SOURCE_MISSING |
| MCR-029 | 01 | — | — | SOURCE_MISSING |
| MCR-030 | 01 | — | — | SOURCE_MISSING |
| MCR-031 | 02 | — | — | SOURCE_MISSING |
| MCR-032 | 02 | — | — | SOURCE_MISSING |
| MCR-033 | 02 | — | — | SOURCE_MISSING |
| MCR-034 | 02 | — | — | SOURCE_MISSING |
| MCR-035 | 02 | — | — | SOURCE_MISSING |
| MCR-036 | 02 | — | — | SOURCE_MISSING |
| MCR-037 | 02 | — | — | SOURCE_MISSING |
| MCR-038 | 02 | — | — | SOURCE_MISSING |
| MCR-039 | 02 | — | — | SOURCE_MISSING |
| MCR-040 | 02 | — | — | SOURCE_MISSING |
| MCR-041 | 02 | — | — | SOURCE_MISSING |
| MCR-042 | 02 | — | — | SOURCE_MISSING |
| MCR-043 | 03 | — | — | SOURCE_MISSING |
| MCR-044 | 03 | — | — | SOURCE_MISSING |
| MCR-045 | 03 | — | — | SOURCE_MISSING |
| MCR-046 | 03 | — | — | SOURCE_MISSING |
| MCR-047 | 03 | — | — | SOURCE_MISSING |
| MCR-048 | 03 | — | — | SOURCE_MISSING |
| MCR-049 | 03 | — | — | SOURCE_MISSING |
| MCR-050 | 03 | — | — | SOURCE_MISSING |
| MCR-051 | 03 | — | — | SOURCE_MISSING |
| MCR-052 | 03 | — | — | SOURCE_MISSING |
| MCR-053 | 03 | — | — | SOURCE_MISSING |
| MCR-054 | 03 | — | — | SOURCE_MISSING |
| MCR-055 | 03 | — | — | SOURCE_MISSING |
| MCR-056 | 03 | — | — | SOURCE_MISSING |
| MCR-057 | 03 | — | — | SOURCE_MISSING |
| MCR-058 | 04 | — | — | SOURCE_MISSING |
| MCR-059 | 04 | — | — | SOURCE_MISSING |
| MCR-060 | 04 | — | — | SOURCE_MISSING |
| MCR-061 | 04 | — | — | SOURCE_MISSING |
| MCR-062 | 04 | — | — | SOURCE_MISSING |
| MCR-063 | 04 | — | — | SOURCE_MISSING |
| MCR-064 | 04 | — | — | SOURCE_MISSING |
| MCR-065 | 04 | — | — | SOURCE_MISSING |
| MCR-066 | 04 | — | — | SOURCE_MISSING |
| MCR-067 | 04 | — | — | SOURCE_MISSING |
| MCR-068 | 04 | — | — | SOURCE_MISSING |
| MCR-069 | 04 | — | — | SOURCE_MISSING |
| MCR-070 | 04 | — | — | SOURCE_MISSING |
| MCR-071 | 04 | — | — | SOURCE_MISSING |
| MCR-072 | 04 | — | — | SOURCE_MISSING |
| MCR-073 | 04 | — | — | SOURCE_MISSING |
| MCR-074 | 04 | — | — | SOURCE_MISSING |
| MCR-075 | 04 | — | — | SOURCE_MISSING |
| MCR-076 | 04 | — | — | SOURCE_MISSING |
| MCR-077 | 04 | — | — | SOURCE_MISSING |
| MCR-078 | 04 | — | — | SOURCE_MISSING |
| MCR-079 | 04 | — | — | SOURCE_MISSING |
| MCR-080 | 04 | — | — | SOURCE_MISSING |
| MCR-081 | 04 | — | — | SOURCE_MISSING |
| MCR-082 | 04 | — | — | SOURCE_MISSING |
| MCR-083 | 04 | — | — | SOURCE_MISSING |
| MCR-084 | 04 | — | — | SOURCE_MISSING |
| MCR-085 | 04 | — | — | SOURCE_MISSING |
| MCR-086 | 04 | — | — | SOURCE_MISSING |
| MCR-087 | 04 | — | — | SOURCE_MISSING |
| MCR-088 | 04 | — | — | SOURCE_MISSING |
| MCR-089 | 04 | — | — | SOURCE_MISSING |
| MCR-090 | 04 | — | — | SOURCE_MISSING |
| MCR-091 | 04 | — | — | SOURCE_MISSING |
| MCR-092 | 04 | — | — | SOURCE_MISSING |
| MCR-093 | 04 | — | — | SOURCE_MISSING |
| MCR-094 | 04 | — | — | SOURCE_MISSING |
| MCR-095 | 04 | — | — | SOURCE_MISSING |
| MCR-096 | 04 | — | — | SOURCE_MISSING |
| MCR-097 | 04 | — | — | SOURCE_MISSING |
| MCR-098 | 04 | — | — | SOURCE_MISSING |
| MCR-099 | 04 | — | — | SOURCE_MISSING |
| MCR-100 | 04 | — | — | SOURCE_MISSING |
| MCR-101 | 04 | — | — | SOURCE_MISSING |
| MCR-102 | 04 | — | — | SOURCE_MISSING |
| MCR-103 | 04 | — | — | SOURCE_MISSING |
| MCR-104 | 04 | — | — | SOURCE_MISSING |
| MCR-105 | 04 | — | — | SOURCE_MISSING |
| MCR-106 | 04 | — | — | SOURCE_MISSING |
| MCR-107 | 04 | — | — | SOURCE_MISSING |
| MCR-108 | 04 | — | — | SOURCE_MISSING |
| MCR-109 | 04 | — | — | SOURCE_MISSING |
| MCR-110 | 04 | — | — | SOURCE_MISSING |
| MCR-111 | 04 | — | — | SOURCE_MISSING |
| MCR-112 | 04 | — | — | SOURCE_MISSING |
| MCR-113 | 04 | — | — | SOURCE_MISSING |
| MCR-114 | 04 | — | — | SOURCE_MISSING |
| MCR-115 | 04 | — | — | SOURCE_MISSING |
| MCR-116 | 04 | — | — | SOURCE_MISSING |
| MCR-117 | 04 | — | — | SOURCE_MISSING |
| MCR-118 | 04 | — | — | SOURCE_MISSING |
| MCR-119 | 04 | — | — | SOURCE_MISSING |
| MCR-120 | 04 | — | — | SOURCE_MISSING |
| MCR-121 | 04 | — | — | SOURCE_MISSING |
| MCR-122 | 04 | — | — | SOURCE_MISSING |
| MCR-123 | 04 | — | — | SOURCE_MISSING |
| MCR-124 | 04 | — | — | SOURCE_MISSING |
| MCR-125 | 04 | — | — | SOURCE_MISSING |
| MCR-126 | 04 | — | — | SOURCE_MISSING |
| MCR-127 | 04 | — | — | SOURCE_MISSING |
| MCR-128 | 04 | — | — | SOURCE_MISSING |
| MCR-129 | 04 | — | — | SOURCE_MISSING |
| MCR-130 | 04 | — | — | SOURCE_MISSING |
| MCR-131 | 04 | — | — | SOURCE_MISSING |
| MCR-132 | 04 | — | — | SOURCE_MISSING |
| MCR-133 | 04 | — | — | SOURCE_MISSING |
| MCR-134 | 04 | — | — | SOURCE_MISSING |
| MCR-135 | 04 | — | — | SOURCE_MISSING |
| MCR-136 | 05 | — | — | SOURCE_MISSING |
| MCR-137 | 05 | — | — | SOURCE_MISSING |
| MCR-138 | 05 | — | — | SOURCE_MISSING |
| MCR-139 | 05 | — | — | SOURCE_MISSING |
| MCR-140 | 05 | — | — | SOURCE_MISSING |
| MCR-141 | 05 | — | — | SOURCE_MISSING |
| MCR-142 | 05 | — | — | SOURCE_MISSING |
| MCR-143 | 05 | — | — | SOURCE_MISSING |
| MCR-144 | 05 | — | — | SOURCE_MISSING |
| MCR-145 | 05 | — | — | SOURCE_MISSING |
| MCR-146 | 05 | — | — | SOURCE_MISSING |
| MCR-147 | 05 | — | — | SOURCE_MISSING |
| MCR-148 | 05 | — | — | SOURCE_MISSING |
| MCR-149 | 05 | — | — | SOURCE_MISSING |
| MCR-150 | 05 | — | — | SOURCE_MISSING |
| MCR-151 | 05 | — | — | SOURCE_MISSING |
| MCR-152 | 05 | — | — | SOURCE_MISSING |
| MCR-153 | 05 | — | — | SOURCE_MISSING |
| MCR-154 | 05 | — | — | SOURCE_MISSING |
| MCR-155 | 05 | — | — | SOURCE_MISSING |
| MCR-156 | 05 | — | — | SOURCE_MISSING |
| MCR-157 | 05 | — | — | SOURCE_MISSING |
| MCR-158 | 05 | — | — | SOURCE_MISSING |
| MCR-159 | 05 | — | — | SOURCE_MISSING |
| MCR-160 | 05 | — | — | SOURCE_MISSING |
| MCR-161 | 05 | — | — | SOURCE_MISSING |
| MCR-162 | 05 | — | — | SOURCE_MISSING |
| MCR-163 | 05 | — | — | SOURCE_MISSING |
| MCR-164 | 06/07 | — | — | SOURCE_MISSING |
| MCR-165 | 06/07 | — | — | SOURCE_MISSING |
| MCR-166 | 06/07 | — | — | SOURCE_MISSING |
| MCR-167 | 06/07 | — | — | SOURCE_MISSING |
| MCR-168 | 06/07 | — | — | SOURCE_MISSING |
| MCR-169 | 06/07 | — | — | SOURCE_MISSING |
| MCR-170 | 06/07 | — | — | SOURCE_MISSING |
| MCR-171 | 06/07 | — | — | SOURCE_MISSING |
| MCR-172 | 06/07 | — | — | SOURCE_MISSING |
| MCR-173 | 06/07 | — | — | SOURCE_MISSING |
| MCR-174 | 06/07 | — | — | SOURCE_MISSING |
| MCR-175 | 06/07 | — | — | SOURCE_MISSING |
| MCR-176 | 06/07 | — | — | SOURCE_MISSING |
| MCR-177 | 06/07 | — | — | SOURCE_MISSING |
| MCR-178 | 06/07 | — | — | SOURCE_MISSING |
| MCR-179 | 06/07 | — | — | SOURCE_MISSING |
| MCR-180 | 06/07 | — | — | SOURCE_MISSING |
| MCR-181 | 06/07 | — | — | SOURCE_MISSING |
| MCR-182 | 06/07 | — | — | SOURCE_MISSING |
| MCR-183 | 06/07 | — | — | SOURCE_MISSING |
| MCR-184 | 06/07 | — | — | SOURCE_MISSING |
| MCR-185 | 06/07 | — | — | SOURCE_MISSING |
| MCR-186 | 06/07 | — | — | SOURCE_MISSING |
| MCR-187 | 06/07 | — | — | SOURCE_MISSING |
| MCR-188 | 06/07 | — | — | SOURCE_MISSING |
| MCR-189 | 06/07 | — | — | SOURCE_MISSING |
| MCR-190 | 06/07 | — | — | SOURCE_MISSING |
| MCR-191 | 06/07 | — | — | SOURCE_MISSING |
| MCR-192 | 08 | — | — | SOURCE_MISSING |
| MCR-193 | 08 | — | — | SOURCE_MISSING |
| MCR-194 | 08 | — | — | SOURCE_MISSING |
| MCR-195 | 08 | — | — | SOURCE_MISSING |
| MCR-196 | 08 | — | — | SOURCE_MISSING |
| MCR-197 | 08 | — | — | SOURCE_MISSING |
| MCR-198 | 08 | — | — | SOURCE_MISSING |
| MCR-199 | 08 | — | — | SOURCE_MISSING |
| MCR-200 | 08 | — | — | SOURCE_MISSING |
| MCR-201 | 08 | — | — | SOURCE_MISSING |
| MCR-202 | 08 | — | — | SOURCE_MISSING |
| MCR-203 | 08 | — | — | SOURCE_MISSING |
| MCR-204 | 08 | — | — | SOURCE_MISSING |
| MCR-205 | 08 | — | — | SOURCE_MISSING |
| MCR-206 | 08 | — | — | SOURCE_MISSING |
| MCR-207 | 08 | — | — | SOURCE_MISSING |
| MCR-208 | 08 | — | — | SOURCE_MISSING |
| MCR-209 | 08 | — | — | SOURCE_MISSING |
| MCR-210 | 08 | — | — | SOURCE_MISSING |
| MCR-211 | 08 | — | — | SOURCE_MISSING |
| MCR-212 | 08 | — | — | SOURCE_MISSING |
| MCR-213 | 08 | — | — | SOURCE_MISSING |
| MCR-214 | 08 | — | — | SOURCE_MISSING |
| MCR-215 | 08 | — | — | SOURCE_MISSING |
| MCR-216 | 09 | — | — | SOURCE_MISSING |
| MCR-217 | 09 | — | — | SOURCE_MISSING |
| MCR-218 | 09 | — | — | SOURCE_MISSING |
| MCR-219 | 09 | — | — | SOURCE_MISSING |
| MCR-220 | 09 | — | — | SOURCE_MISSING |
| MCR-221 | 09 | — | — | SOURCE_MISSING |
| MCR-222 | 09 | — | — | SOURCE_MISSING |
| MCR-223 | 09 | — | — | SOURCE_MISSING |
| MCR-224 | 09 | — | — | SOURCE_MISSING |
| MCR-225 | 09 | — | — | SOURCE_MISSING |
| MCR-226 | 09 | — | — | SOURCE_MISSING |
| MCR-227 | 09 | — | — | SOURCE_MISSING |
| MCR-228 | 09 | — | — | SOURCE_MISSING |
| MCR-229 | 09 | — | — | SOURCE_MISSING |
| MCR-230 | 09 | — | — | SOURCE_MISSING |
| MCR-231 | 09 | — | — | SOURCE_MISSING |
| MCR-232 | 09 | — | — | SOURCE_MISSING |
| MCR-233 | 09 | — | — | SOURCE_MISSING |
| MCR-234 | 09 | — | — | SOURCE_MISSING |
| MCR-235 | 09 | — | — | SOURCE_MISSING |
| MCR-236 | 09 | — | — | SOURCE_MISSING |
| MCR-237 | 09 | — | — | SOURCE_MISSING |
| MCR-238 | 09 | — | — | SOURCE_MISSING |
| MCR-239 | 09 | — | — | SOURCE_MISSING |
| MCR-240 | 09 | — | — | SOURCE_MISSING |
| MCR-241 | 09 | — | — | SOURCE_MISSING |
| MCR-242 | 09 | — | — | SOURCE_MISSING |
| MCR-243 | 09 | — | — | SOURCE_MISSING |
| MCR-244 | 10 | — | — | SOURCE_MISSING |
| MCR-245 | 10 | — | — | SOURCE_MISSING |
| MCR-246 | 10 | — | — | SOURCE_MISSING |
| MCR-247 | 10 | — | — | SOURCE_MISSING |
| MCR-248 | 10 | — | — | SOURCE_MISSING |
| MCR-249 | 10 | — | — | SOURCE_MISSING |
| MCR-250 | 10 | — | — | SOURCE_MISSING |
| MCR-251 | 10 | — | — | SOURCE_MISSING |
| MCR-252 | 10 | — | — | SOURCE_MISSING |
| MCR-253 | 10 | — | — | SOURCE_MISSING |
| MCR-254 | 10 | — | — | SOURCE_MISSING |
| MCR-255 | 10 | — | — | SOURCE_MISSING |
| MCR-256 | 10 | — | — | SOURCE_MISSING |
| MCR-257 | 10 | — | — | SOURCE_MISSING |
| MCR-258 | 10 | — | — | SOURCE_MISSING |
| MCR-259 | 10 | — | — | SOURCE_MISSING |
| MCR-260 | 10 | — | — | SOURCE_MISSING |
| MCR-261 | 10 | — | — | SOURCE_MISSING |
| MCR-262 | 10 | — | — | SOURCE_MISSING |
| MCR-263 | 10 | — | — | SOURCE_MISSING |
| MCR-264 | 10 | — | — | SOURCE_MISSING |
| MCR-265 | 10 | — | — | SOURCE_MISSING |
| MCR-266 | 10 | — | — | SOURCE_MISSING |
| MCR-267 | 10 | — | — | SOURCE_MISSING |
| MCR-268 | 10 | — | — | SOURCE_MISSING |
| MCR-269 | 10 | — | — | SOURCE_MISSING |
| MCR-270 | 10 | — | — | SOURCE_MISSING |
| MCR-271 | 10 | — | — | SOURCE_MISSING |
| MCR-272 | 10 | — | — | SOURCE_MISSING |
| MCR-273 | 10 | — | — | SOURCE_MISSING |
| MCR-274 | 10 | — | — | SOURCE_MISSING |
| MCR-275 | 10 | — | — | SOURCE_MISSING |
| MCR-276 | 10 | — | — | SOURCE_MISSING |
| MCR-277 | 10 | — | — | SOURCE_MISSING |
| MCR-278 | 10 | — | — | SOURCE_MISSING |
| MCR-279 | 10 | — | — | SOURCE_MISSING |
| MCR-280 | 10 | — | — | SOURCE_MISSING |
| MCR-281 | 10 | — | — | SOURCE_MISSING |
| MCR-282 | 10 | — | — | SOURCE_MISSING |
| MCR-283 | 10 | — | — | SOURCE_MISSING |
| MCR-284 | 10 | — | — | SOURCE_MISSING |
| MCR-285 | 10 | — | — | SOURCE_MISSING |
| MCR-286 | 10 | — | — | SOURCE_MISSING |
| MCR-287 | 10 | — | — | SOURCE_MISSING |
| MCR-288 | 10 | — | — | SOURCE_MISSING |
| MCR-289 | 10 | — | — | SOURCE_MISSING |
| MCR-290 | 10 | — | — | SOURCE_MISSING |
| MCR-291 | 10 | — | — | SOURCE_MISSING |
| MCR-292 | 10 | — | — | SOURCE_MISSING |
| MCR-293 | 10 | — | — | SOURCE_MISSING |
| MCR-294 | 10 | — | — | SOURCE_MISSING |
| MCR-295 | 10 | — | — | SOURCE_MISSING |
| MCR-296 | 10 | — | — | SOURCE_MISSING |
| MCR-297 | 10 | — | — | SOURCE_MISSING |
| MCR-298 | 10 | — | — | SOURCE_MISSING |
| MCR-299 | 11 | — | — | SOURCE_MISSING |
| MCR-300 | 11 | — | — | SOURCE_MISSING |
| MCR-301 | 11 | — | — | SOURCE_MISSING |
| MCR-302 | 11 | — | — | SOURCE_MISSING |
| MCR-303 | 11 | — | — | SOURCE_MISSING |
| MCR-304 | 11 | — | — | SOURCE_MISSING |
| MCR-305 | 11 | — | — | SOURCE_MISSING |
| MCR-306 | 11 | — | — | SOURCE_MISSING |
| MCR-307 | 11 | — | — | SOURCE_MISSING |
| MCR-308 | 11 | — | — | SOURCE_MISSING |
| MCR-309 | 11 | — | — | SOURCE_MISSING |
| MCR-310 | 11 | — | — | SOURCE_MISSING |
| MCR-311 | 11 | — | — | SOURCE_MISSING |
| MCR-312 | 11 | — | — | SOURCE_MISSING |
| MCR-313 | 11 | — | — | SOURCE_MISSING |
| MCR-314 | 11 | — | — | SOURCE_MISSING |
| MCR-315 | 11 | — | — | SOURCE_MISSING |
| MCR-316 | 11 | — | — | SOURCE_MISSING |
| MCR-317 | 11 | — | — | SOURCE_MISSING |
| MCR-318 | 11 | — | — | SOURCE_MISSING |
| MCR-319 | 11 | — | — | SOURCE_MISSING |
| MCR-320 | 11 | — | — | SOURCE_MISSING |
| MCR-321 | 11 | — | — | SOURCE_MISSING |
| MCR-322 | 11 | — | — | SOURCE_MISSING |
| MCR-323 | 12 | — | — | SOURCE_MISSING |
| MCR-324 | 12 | — | — | SOURCE_MISSING |
| MCR-325 | 12 | — | — | SOURCE_MISSING |
| MCR-326 | 12 | — | — | SOURCE_MISSING |
| MCR-327 | 12 | — | — | SOURCE_MISSING |
| MCR-328 | 12 | — | — | SOURCE_MISSING |
| MCR-329 | 12 | — | — | SOURCE_MISSING |
| MCR-330 | 12 | — | — | SOURCE_MISSING |
| MCR-331 | 12 | — | — | SOURCE_MISSING |
| MCR-332 | 12 | — | — | SOURCE_MISSING |
| MCR-333 | 12 | — | — | SOURCE_MISSING |
| MCR-334 | 12 | — | — | SOURCE_MISSING |
| MCR-335 | 12 | — | — | SOURCE_MISSING |
| MCR-336 | 12 | — | — | SOURCE_MISSING |
| MCR-337 | 12 | — | — | SOURCE_MISSING |
| MCR-338 | 12 | — | — | SOURCE_MISSING |
| MCR-339 | 12 | — | — | SOURCE_MISSING |
| MCR-340 | 12 | — | — | SOURCE_MISSING |
| MCR-341 | 12 | — | — | SOURCE_MISSING |
| MCR-342 | 12 | — | — | SOURCE_MISSING |
| MCR-343 | 13 | — | — | SOURCE_MISSING |
| MCR-344 | 13 | — | — | SOURCE_MISSING |
| MCR-345 | 13 | — | — | SOURCE_MISSING |
| MCR-346 | 13 | — | — | SOURCE_MISSING |
| MCR-347 | 13 | — | — | SOURCE_MISSING |
| MCR-348 | 13 | — | — | SOURCE_MISSING |
| MCR-349 | 13 | — | — | SOURCE_MISSING |
| MCR-350 | 13 | — | — | SOURCE_MISSING |
| MCR-351 | 13 | — | — | SOURCE_MISSING |
| MCR-352 | 13 | — | — | SOURCE_MISSING |
| MCR-353 | 13 | — | — | SOURCE_MISSING |
| MCR-354 | 13 | — | — | SOURCE_MISSING |
| MCR-355 | 13 | — | — | SOURCE_MISSING |
| MCR-356 | 13 | — | — | SOURCE_MISSING |
| MCR-357 | 13 | — | — | SOURCE_MISSING |
| MCR-358 | 13 | — | — | SOURCE_MISSING |
| MCR-359 | 14 | — | — | SOURCE_MISSING |
| MCR-360 | 14 | — | — | SOURCE_MISSING |
| MCR-361 | 14 | — | — | SOURCE_MISSING |
| MCR-362 | 14 | — | — | SOURCE_MISSING |
| MCR-363 | 14 | — | — | SOURCE_MISSING |
| MCR-364 | 14 | — | — | SOURCE_MISSING |
| MCR-365 | 14 | — | — | SOURCE_MISSING |
| MCR-366 | 14 | — | — | SOURCE_MISSING |
| MCR-367 | 14 | — | — | SOURCE_MISSING |
| MCR-368 | 14 | — | — | SOURCE_MISSING |
| MCR-369 | 14 | — | — | SOURCE_MISSING |
| MCR-370 | 14 | — | — | SOURCE_MISSING |
| MCR-371 | 14 | — | — | SOURCE_MISSING |
| MCR-372 | 14 | — | — | SOURCE_MISSING |
| MCR-373 | 14 | — | — | SOURCE_MISSING |
| MCR-374 | 14 | — | — | SOURCE_MISSING |
| MCR-375 | 14 | — | — | SOURCE_MISSING |
| MCR-376 | 14 | — | — | SOURCE_MISSING |
| MCR-377 | 14 | — | — | SOURCE_MISSING |
| MCR-378 | 14 | — | — | SOURCE_MISSING |
| MCR-379 | 14 | — | — | SOURCE_MISSING |
| MCR-380 | 14 | — | — | SOURCE_MISSING |
| MCR-381 | 15 | — | — | SOURCE_MISSING |
| MCR-382 | 15 | — | — | SOURCE_MISSING |
| MCR-383 | 15 | — | — | SOURCE_MISSING |
| MCR-384 | 15 | — | — | SOURCE_MISSING |
| MCR-385 | 15 | — | — | SOURCE_MISSING |
| MCR-386 | 15 | — | — | SOURCE_MISSING |
| MCR-387 | 15 | — | — | SOURCE_MISSING |
| MCR-388 | 15 | — | — | SOURCE_MISSING |
| MCR-389 | 15 | — | — | SOURCE_MISSING |
| MCR-390 | 15 | — | — | SOURCE_MISSING |
| MCR-391 | 15 | — | — | SOURCE_MISSING |
| MCR-392 | 15 | — | — | SOURCE_MISSING |
| MCR-393 | 15 | — | — | SOURCE_MISSING |
| MCR-394 | 15 | — | — | SOURCE_MISSING |
| MCR-395 | 15 | — | — | SOURCE_MISSING |
| MCR-396 | 15 | — | — | SOURCE_MISSING |
| MCR-397 | 15 | — | — | SOURCE_MISSING |
| MCR-398 | 15 | — | — | SOURCE_MISSING |
| MCR-399 | 15 | — | — | SOURCE_MISSING |
| MCR-400 | 15 | — | — | SOURCE_MISSING |
| MCR-401 | 16 | — | — | SOURCE_MISSING |
| MCR-402 | 16 | — | — | SOURCE_MISSING |
| MCR-403 | 16 | — | — | SOURCE_MISSING |
| MCR-404 | 16 | — | — | SOURCE_MISSING |
| MCR-405 | 16 | — | — | SOURCE_MISSING |
| MCR-406 | 16 | — | — | SOURCE_MISSING |
| MCR-407 | 16 | — | — | SOURCE_MISSING |
| MCR-408 | 16 | — | — | SOURCE_MISSING |
| MCR-409 | 16 | — | — | SOURCE_MISSING |
| MCR-410 | 16 | — | — | SOURCE_MISSING |
| MCR-411 | 16 | — | — | SOURCE_MISSING |
| MCR-412 | 16 | — | — | SOURCE_MISSING |
| MCR-413 | 16 | — | — | SOURCE_MISSING |
| MCR-414 | 16 | — | — | SOURCE_MISSING |
| MCR-415 | 16 | — | — | SOURCE_MISSING |
| MCR-416 | 16 | — | — | SOURCE_MISSING |
| MCR-417 | 16 | — | — | SOURCE_MISSING |
| MCR-418 | 16 | — | — | SOURCE_MISSING |
| MCR-419 | 16 | — | — | SOURCE_MISSING |
| MCR-420 | 16 | — | — | SOURCE_MISSING |
| MCR-421 | 16 | — | — | SOURCE_MISSING |
| MCR-422 | 16 | — | — | SOURCE_MISSING |
| MCR-423 | 16 | — | — | SOURCE_MISSING |
| MCR-424 | 16 | — | — | SOURCE_MISSING |

## ۵. گیت تکمیل T02
- مسیر و خط، وضعیت و آزمون لازم هر ۱۴۲ بند در بخش ۱ ثبت شده است. نتایج اجراهای هدفمند و شکاف‌های تصمیم در گزارش MCR-T02 آمده‌اند. [شواهد اجرا](../../execution/reports/MCR-T02.md)
- معیار پذیرش مصوب T02 ممیزی ۱۴۲ بند معنایی است. وضعیت `SOURCE_MISSING` در موجودی تاریخی، وضعیت دسترسی به منبع هر شناسه را ثبت می‌کند. معیار پذیرش T44 به شاهد آزمون یکپارچهٔ هر بند RS و کنترل‌های رگرسیون وابسته است.
- هنگام بازیابی، جدول با ستون‌های `requirement_id | approved_text | source | code_path:line | status | task_id | acceptance | test | evidence_sha | decision` تکمیل شود. `SOURCE_MISSING` وضعیت منبع است و وضعیت پیاده‌سازی محسوب نمی‌شود.
- عدم شروع T03 یا توسعه قابلیت‌ها برخلاف پیش‌نیازها و تأیید مدیر؛ هیچ Commit/Push/Merge/Deploy خودکار.
