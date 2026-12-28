import type { CampaignFieldError } from './campaign-form';

const messages: Record<string, string> = {
  'Confirm a valid campaign base price for every affected price target.':
    'در پیش‌نمایش قانون، برای محصولات و تنوع‌های مشمول که قیمت پایهٔ معتبر ندارند قیمت و دلیل ثبت را وارد کنید.',
  'The campaign base price changed. Reload the product.':
    'قیمت پایه تغییر کرده است. پیش‌نمایش محصول را دوباره بگیرید.',
  'The campaign base price must be at least the ordinary sale price.':
    'قیمت پایه باید دست‌کم برابر قیمت عادی محصول یا تنوع باشد.',
  'The activity dates do not overlap the festival.':
    'زمان این فعالیت با بازهٔ جشنواره هم‌پوشانی ندارد.',
  'Some offer products are outside the linked festival and will not receive this discount.':
    'بعضی محصولات پیشنهاد خارج از جشنواره‌اند. تخفیف فقط روی محصولات مشترک اعمال می‌شود.',
  'Choose products eligible for both the sales offer and its festival.':
    'محصولات مشترک پیشنهاد و جشنواره را بررسی کنید. در بستهٔ ترکیبی، همهٔ محصولات بسته باید در جشنواره باشند.',
  'Choose an existing collection for the festival.': 'یک مجموعهٔ دیگر برای جشنواره انتخاب کنید.',
  'Choose valid festival members and exclusions.': 'محصولات انتخابی و استثناها را بررسی کنید.',
  'Choose available festival products.': 'بعضی از محصولات انتخاب‌شده دیگر در کاتالوگ فعال نیستند.',
  'Choose at most 5000 products for a fixed festival group.':
    'تعداد محصولات یک گروه ثابت حداکثر ۵٬۰۰۰ است.',
  'Choose a future start time to schedule this sales offer.':
    'برای زمان‌بندی، زمان آغاز پیشنهاد را در آینده قرار دهید.',
  'Another sales offer overlaps this period and product scope. Checkout applies the eligible combination.':
    'پیشنهاد فروش دیگری در این بازه برای بعضی از همین محصولات وجود دارد. مبلغ نهایی در تسویه‌حساب براساس پیشنهادهای واجد شرایط تعیین می‌شود.',
  'The sales page has no sellable products.':
    'برای صفحهٔ عمومی دست‌کم یک محصول قابل فروش لازم است. محدوده و موجودی محصولات را بررسی کنید.',
  'A group price adjustment requires a fixed offer price draft.':
    'برای محاسبهٔ گروهی، نوع تخفیف را روی قیمت ویژه بگذارید.',
  'The group percentage cannot exceed 50 percent.': 'درصد گروهی نمی‌تواند بیشتر از ۵۰ باشد.',
  'Choose active products in the sales scope for the group price.':
    'برای قیمت گروهی فقط محصولات فعالِ محدودهٔ پیشنهاد را انتخاب کنید.',
  'Confirm the campaign base price for every group price target.':
    'قیمت پایهٔ ردیف‌های انتخاب‌شده را در کاتالوگ بررسی کنید.',
  'Each proposed group price must be positive and no higher than its ordinary price.':
    'مقدار گروهی یا انتخاب محصولات را تغییر دهید. قیمت پیشنهادی هر ردیف باید مثبت و حداکثر برابر قیمت عادی باشد.',
  'Choose at least one group price target that is not excluded.':
    'دست‌کم یک ردیف مشمول را برای قیمت گروهی انتخاب کنید.',
  'A sales offer can contain at most 500 special price targets.':
    'برای هر پیشنهاد می‌توانید تا ۵۰۰ ردیف قیمت ویژه ثبت کنید.',
  'The quota changed. Reload before saving.':
    'سهمیه تغییر کرده است. قبل از ذخیره دوباره سهمیه‌ها را بارگذاری کنید.',
  'The quota exceeds sellable stock.': 'ماندهٔ سهمیه از موجودی قابل فروش بیشتر است.',
  'The quota is below confirmed, manual, or reserved quantities.':
    'سقف سهمیه باید فروش قطعی، دستی و رزروهای فعال را پوشش دهد.',
  'The product already uses a different quota mode in this campaign.':
    'سهمیهٔ این محصول در همین پیشنهاد با حالت دیگری ثبت شده است.',
  'Set a campaign budget before configuring a promotion.':
    'ابتدا بودجهٔ مثبت کمپین را در پیش‌نویس ثبت کنید.',
  'Set an eligible product and promotion for a current campaign.':
    'محصول مشمول قانون تخفیف یک کمپین جاری را انتخاب کنید.',
  'Choose active rate targets in the festival scope.':
    'نرخ اختصاصی را برای محصول یا واریانت فعال در محدودهٔ جشنواره ثبت کنید.',
  'Choose an available campaign destination.': 'مقصد انتخاب‌شده در فروشگاه در دسترس نیست.',
  'Choose a campaign destination without a page number.':
    'نشانی مقصد را بدون شمارهٔ صفحه وارد کنید.',
  'Choose an available festival.': 'جشنوارهٔ انتخاب‌شده در دسترس نیست.',
  'Choose an available sales campaign.': 'پیشنهاد فروش انتخاب‌شده در دسترس نیست.',
  'The encoded campaign destination is too long.': 'مسیر مقصد بیش از حد طولانی است.',
  'Marketing settings require a dedicated marketing campaign.':
    'این تنظیمات برای کمپین بازاریابی مستقل در دسترس‌اند.',
  'Provide the campaign destination and marketing settings.':
    'مقصد و تنظیمات بازاریابی کمپین را وارد کنید.',
  'Advertising campaigns use a separate advertising budget and destination.':
    'بودجه و مقصد تبلیغات را در فرم کمپین بازاریابی ثبت کنید.',
  'Enter a valid festival theme name.': 'نام معتبر برای تم وارد کنید.',
  'Enter a valid festival theme description.': 'توضیحات تم دارای نویسهٔ نامعتبر است.',
  'This archived theme cannot be selected for a new design.':
    'این تم بایگانی شده است. تم دیگری از کتابخانه انتخاب کنید.',
  'Choose a name different from the built-in themes.':
    'برای تم مستقل، نامی غیر از تم‌های آماده انتخاب کنید.',
  'That theme name is already in use.': 'این نام تم قبلاً استفاده شده است.',
  'The festival theme has changed or was archived.':
    'تم تغییر کرده یا بایگانی شده است. فهرست را تازه کنید و دوباره نسخهٔ موردنظر را باز کنید.',
  'This festival theme is in use. Archive it instead.':
    'این تم در تنظیمات یا سابقهٔ یک جشنواره استفاده شده است. می‌توانید آن را بایگانی کنید.',
  'Festival theme version was not found.': 'نسخهٔ انتخاب‌شدهٔ تم پیدا نشد.',
  'Enter an unambiguous Solar Hijri date and time in Tehran.':
    'تاریخ و ساعت شمسی را با الگوی فرم وارد کنید.',
  'The end time must follow the start time.': 'زمان پایان باید بعد از زمان آغاز باشد.',
  'The campaign end time has passed.': 'زمان پایان کمپین گذشته است.',
  'This activity cannot be copied.': 'تکثیر برای این فعالیت در دسترس نیست.',
  'This campaign copy identifier is already in use.':
    'این درخواست قبلاً برای ساخت یک پیش‌نویس استفاده شده است.',
  'The draft copy quota exceeds current sellable stock.':
    'سقف سهمیهٔ مبدأ از موجودی قابل فروش فعلی بیشتر است.',
  'The saved festival design is invalid.': 'طرح ذخیره‌شده معتبر نیست. طراحی لندینگ را بررسی کنید.',
  'A linked activity has no remaining time within the festival window.':
    'زمان باقی‌ماندهٔ یکی از فعالیت‌های مرتبط با بازهٔ جشنواره هم‌پوشانی ندارد.',
  'The copy window must include all timed festival content.':
    'بازهٔ نسخهٔ تازه را طوری انتخاب کنید که زمان همهٔ بخش‌ها و جایگاه‌های جشنواره در آن جا شود.',
  'Live editing is only available during an active campaign.':
    'ویرایش و انتشار مستقیم در بازهٔ فعال فعالیت در دسترس است.',
  'Change at least one campaign field first.': 'دست‌کم یکی از فیلدهای فعالیت را تغییر دهید.',
  'Enter the required campaign name and description.': 'نام و متن‌های الزامی فعالیت را وارد کنید.',
  'Enter the reason for publishing this change.': 'دلیل انتشار تغییرات را وارد کنید.',
  'Preview the current changes again before publishing.':
    'پیش از انتشار دوباره پیش‌نمایش تغییرات را بگیرید.',
  'Provide a new end time only when extending a festival.':
    'زمان پایان جدید جشنواره را انتخاب کنید.',
  'Only a festival before its end can be extended.':
    'تا قبل از پایان جشنواره می‌توانید آن را تمدید کنید.',
  'The new end time must be later than the current end time.':
    'زمان پایان جدید باید بعد از زمان پایان فعلی باشد.',
  'Align the scheduled sales offers with the extended festival window.':
    'زمان پیشنهادهای فروش مرتبط را با بازهٔ جدید جشنواره هماهنگ کنید.',
  'A linked festival has ended. Review the activity relationship.':
    'جشنوارهٔ مرتبط پایان یافته است. ارتباط این فعالیت را بازبینی کنید.',
  'A linked festival is paused. Resume the festival first.':
    'جشنوارهٔ مرتبط متوقف است. ابتدا همان جشنواره را از سر بگیرید.',
  'The sales offer needs time within the linked festival window.':
    'بازهٔ پیشنهاد فروش باید با زمان جشنواره اشتراک داشته باشد.',
  'The linked festival must be active before publishing this sales offer.':
    'پس از فعال‌شدن جشنوارهٔ مرتبط می‌توانید این پیشنهاد فروش را منتشر کنید.',
  'Drafts with relationships, usage, or prior operations cannot be discarded.':
    'این پیش‌نویس ارتباط، هزینه، استفاده یا سابقهٔ عملیاتی دارد و کنارگذاری آن ممکن نیست.',
  'Only dedicated marketing or version 2 drafts can be discarded.':
    'کنارگذاری فقط برای پیش‌نویس بازاریابی اختصاصی یا پیش‌نویس نسخهٔ ۲ ممکن است.',
  'Archiving is unavailable until the activity ends.': 'بایگانی پس از پایان فعالیت در دسترس است.',
  'The festival start time has not arrived.': 'زمان آغاز جشنواره هنوز نرسیده است.',
  'The campaign start time has not arrived.':
    'زمان آغاز به وقت تهران هنوز نرسیده است. برای انتشار در زمان آغاز، زمان‌بندی را بزنید.',
  'A festival needs a landing before publication.': 'پیش از انتشار، لندینگ جشنواره را ذخیره کنید.',
  'Configure a promotion for this sales offer.':
    'پیش از تأیید، قانون تخفیف پیشنهاد فروش را ذخیره کنید.',
  'Choose a fixed or dynamic product scope.': 'دامنهٔ ثابت یا پویا را برای محصولات انتخاب کنید.',
  'Choose a product list or categories for the sales scope.':
    'برای این پیشنهاد، محصولات یا دسته‌بندی‌ها را انتخاب کنید.',
  'Use the scope mode saved in the sales offer.':
    'نوع دامنه را در مرحلهٔ انتخاب محصولات بررسی کنید و سپس قانون را دوباره ذخیره کنید.',
  'Save the promotion again to apply the updated sales scope.':
    'برای اعمال محدودهٔ جدید، قانون تخفیف را دوباره ذخیره کنید.',
  'Configure an explicit scope for the version 2 sales offer.':
    'پیش از تأیید، دامنهٔ محصولات پیشنهاد فروش را ذخیره کنید.',
  'Version 2 sales offers cannot be activated in this environment.':
    'فعال‌سازی پیشنهاد فروش نسخهٔ ۲ در این محیط در دسترس نیست.',
  'Choose a smaller fixed scope or a dynamic product scope.':
    'دامنهٔ ثابت کوچک‌تری بسازید یا دامنهٔ پویا را انتخاب کنید.',
  'Choose a price target in the product scope. Use the product entry for a single variant.':
    'قیمت ویژه را برای محصول یا واریانت مشمول ثبت کنید. برای محصول تک‌واریانتی ردیف محصول را به‌کار ببرید.',
  'Try fewer products or remove the coupon to price this basket.':
    'برای محاسبه، سبد نمونه را کوچک‌تر کنید یا کد تخفیف را بردارید.',
  'Choose a customer to evaluate the per-customer redemption limit.':
    'برای بررسی سقف استفادهٔ هر مشتری، شناسهٔ مشتری آزمایشی را وارد کنید.',
  'No eligible offer improves the ordinary price for the sample basket.':
    'پیشنهاد واجد شرایطی با مبلغ کمتر برای این سبد پیدا نشد.',
  'The special price cannot exceed the current ordinary sale price.':
    'قیمت ویژه باید عدد صحیح مثبت و حداکثر برابر قیمت عادیِ فعلی باشد.',
  'Set a valid special price or explicitly exclude every affected price target.':
    'برای تمام محصولات و واریانت‌های مشمول قیمت ویژه تعیین کنید یا آن‌ها را صریحاً از تخفیف خارج کنید.',
  'Sales offers do not have a landing.': 'پیشنهاد فروش صفحهٔ اختصاصی ندارد.',
  'Sales offers do not use campaign banners or channel settings.':
    'برای پیشنهاد فروش، تنظیمات بنر و کانال را وارد نکنید.',
  'Sales offers use an internal campaign identity.':
    'شناسهٔ داخلی پیشنهاد فروش خودکار ساخته می‌شود.',
  'Only the current festival draft can restore a published version.':
    'برای بازگردانی، آخرین پیش‌نویس جشنواره را باز کنید.',
  'Published festival version not found.': 'نسخهٔ منتشرشدهٔ انتخابی برای این جشنواره پیدا نشد.',
  'Archiving is unavailable until the festival ends.': 'جشنواره پس از پایان قابل بایگانی است.',
  'Marketing campaigns do not have a landing.':
    'تنظیمات لندینگ برای جشنواره‌های فروش در دسترس است.',
  'Only a legacy draft can be classified as a festival.':
    'فقط پیش‌نویس کمپین‌های قبلی قابل تبدیل به جشنواره است.',
  'This action is only available for sales festivals.':
    'این عملیات برای جشنوارهٔ فروش در دسترس است.',
  'The collection has no sellable products.':
    'این مجموعه محصول قابل فروش ندارد. قواعد یا موجودی را بررسی کنید و دوباره پیش‌نمایش بگیرید.',
  'Another campaign uses this landing path in the same period.':
    'آدرس صفحه در این بازه به نوبت دیگری از کمپین اختصاص دارد.',
  'Another festival uses the same period. Choose a different time window.':
    'این بازه با جشنوارهٔ دیگری هم‌پوشانی دارد. تاریخ و ساعت را در پیش‌نویس یکی از جشنواره‌ها اصلاح کنید.',
  'Immediate publication is only available for dedicated campaign activities.':
    'انتشار فوری برای جشنواره، پیشنهاد فروش و کمپین بازاریابی اختصاصی در دسترس است.',
  'Banner times must be within the campaign window.':
    'آغاز و پایان هر جایگاه بنر باید در بازهٔ کمپین قرار بگیرد.',
  'The landing path is already assigned.': 'این اسلاگ به صفحهٔ دیگری اختصاص دارد.',
  'The saved landing path and SEO mode are fixed.': 'اسلاگ و نوع صفحه پس از ذخیره ثابت‌اند.',
  'Select published products within the campaign scope.':
    'محصولات فعال و داخل محدودهٔ کمپین را انتخاب کنید.',
  'Select a published banner target.': 'اسلاگ یک دسته یا محصول فعال را وارد کنید.',
  'A catalog attribute filter is not supported by the current definition.':
    'کد ویژگی، گزینه‌ها یا بازهٔ عددی را با تعریف فعلی ویژگی در کاتالوگ تطبیق دهید.',
  'Enter valid campaign tracking labels.': 'شناسه و نام ردیابی را بررسی کنید.',
  'Enter a valid campaign channel.': 'نام کانال را بررسی کنید.',
  'The planned channel cost exceeds the campaign budget.':
    'هزینهٔ برنامه‌ریزی‌شدهٔ کانال از کل بودجهٔ کمپین بیشتر است.',
  'The discount budget is below existing commitments.':
    'سقف تخفیف از تخفیف‌های تعهدشدهٔ سفارش‌های قبلی کمتر است.',
  'No discount budget remains for this campaign.':
    'بودجه‌ای برای تخفیف نمانده است. سقف کمپین یا هزینهٔ کانال را بررسی کنید.',
  'The promotion has reached its redemption limit.': 'سقف تعداد استفاده از این قانون پر شده است.',
  'Configure a promotion for the selected audience.':
    'برای گروه مخاطب انتخاب‌شده، ابتدا قانون تخفیف را ذخیره کنید.',
  'Choose active bundle products in the campaign scope.':
    'محصولات فعال بسته را از محدودهٔ همین کمپین انتخاب کنید.',
  'The remaining budget can reduce the discount below its per-order cap.':
    'بودجهٔ باقی‌مانده ممکن است تخفیف را از سقف تعیین‌شده برای هر سفارش کمتر کند.',
  'The percentage cap reduces the configured discount rate.':
    'سقف درصدی، نرخ واردشده برای قانون را کاهش می‌دهد.',
  'An automatic promotion overlaps this period. Only one rule can apply.':
    'یک تخفیف خودکار دیگر با این بازه هم‌پوشانی دارد. خرید با یک قانون قیمت‌گذاری می‌شود.',
  'The sample basket total exceeds the allowed amount.': 'جمع سبد نمونه از حد مجاز بیشتر است.',
  'Choose available products for the sample basket.': 'برای سبد نمونه محصولات فعال را انتخاب کنید.',
  'No promotion has been saved for this campaign.': 'برای این کمپین هنوز قانون تخفیف ثبت نشده است.',
  'The sample customer is outside the promotion audience.':
    'مشتری نمونه در گروه مخاطب تعیین‌شده قرار نمی‌گیرد.',
  'The sample basket does not meet the promotion conditions.':
    'سبد نمونه شرایط دریافت تخفیف را ندارد.',
  'This campaign slug or tracking identifier is already in use.':
    'اسلاگ یا شناسهٔ ردیابی قبلاً استفاده شده است.',
  'This campaign identifier or name is already assigned to another campaign.':
    'شناسه و نام ردیابی با یک کمپین موجود مطابقت ندارد.',
  'Choose all products or select active products and categories.':
    'همهٔ محصولات یا محدوده‌ای از محصول‌ها و دسته‌ها را انتخاب کنید.',
  'Some products or categories in the campaign scope are unavailable.':
    'بعضی از محصول‌ها یا دسته‌های انتخابی پیدا نشدند یا غیرفعال‌اند.',
  'Choose an available campaign image.': 'تصویر کمپین در دسترس نیست. تصویری دیگر انتخاب کنید.',
  'Supply both the banner link and its label.': 'متن دکمه و مسیر مقصد را با هم وارد کنید.',
  'Display settings belong to the menu or announcement.':
    'تنظیمات نمایش را در جایگاه منو یا نوار اعلان وارد کنید.',
  'Choose either theme colors or custom placement colors.':
    'برای این جایگاه رنگ‌های تم یا رنگ‌های سفارشی را انتخاب کنید.',
  'Use a text color that contrasts with the campaign placement.':
    'رنگ متن باید روی پس‌زمینه و گرادیان جایگاه خوانا باشد.',
  'Choose a public storefront path.': 'یک مسیر عمومی فروشگاه مثل /products را وارد کنید.',
  'The encoded banner link is too long.': 'مسیر مقصد بنر بیش از حد طولانی است.',
  'The destination contains an unsupported or repeated parameter.':
    'پارامترهای مسیر مقصد را بررسی کنید.',
  'The destination already contains tracking parameters.':
    'پارامترهای ردیابی را از مسیر مقصد بردارید.',
  'The festival design has too many sections.': 'طرح جشنواره به سقف تعداد بخش‌ها رسیده است.',
  'Festival section identifiers must be unique.': 'هر بخش جشنواره باید شناسهٔ یکتا داشته باشد.',
  'This festival section type has reached its instance limit.':
    'تعداد بخش‌های این نوع به سقف مجاز رسیده است.',
  'Keep section dates inside the campaign window.': 'زمان هر بخش باید داخل بازهٔ کمپین باشد.',
  'Section artwork needs a desktop image in a content section.':
    'برای رسانهٔ بخش، ابتدا تصویر دسکتاپ را در یک بخش محتوایی انتخاب کنید.',
  'Keep the full product list enabled throughout the campaign.':
    'بخش همهٔ محصولات باید در سراسر کمپین فعال باشد.',
  'Keep the full product list enabled throughout the campaign or choose the storefront catalog as a replacement.':
    'بخش همهٔ محصولات را در تمام بازهٔ جشنواره فعال بگذارید یا فهرست عمومی فروشگاه را به‌عنوان جایگزین انتخاب کنید.',
  'Supply both the slide action label and link.': 'متن و مقصد دکمهٔ اسلاید را با هم وارد کنید.',
  'Choose a desktop image for each festival slide.': 'برای هر اسلاید یک تصویر دسکتاپ انتخاب کنید.',
  'Choose a public storefront path or a festival section.':
    'یک مسیر عمومی فروشگاه یا بخش همین جشنواره را انتخاب کنید.',
  'Choose an active destination section with a compatible time window.':
    'بخش مقصد باید فعال باشد و در تمام بازهٔ نمایش دکمه در دسترس بماند.',
  'Choose a countdown deadline inside the section window and an available linked activity.':
    'تاریخ تایمر را بعد از آغاز و حداکثر تا پایان بخش بگذارید یا فعالیت مرتبطی با مهلت معتبر انتخاب کنید.',
  'Only featured products can change their product source.':
    'انتخاب منبع محصول در بخش «منتخب مدیر» در دسترس است.',
  'Set a maximum price for each budget group.': 'برای هر گروه بودجه سقف قیمت تعیین کنید.',
  'Use a text color that contrasts with all festival backgrounds.':
    'رنگ متن را طوری انتخاب کنید که روی هر دو پس‌زمینه و گرادیان خوانا باشد.',
  'Use readable text, badges and buttons on the festival card.':
    'رنگ متن، قیمت تخفیفی، نشان‌ها و دکمه باید روی سطح کارت خوانا باشند.',
  'Use a quota color that contrasts with the festival card.':
    'رنگ نوار سهمیه باید روی سطح کارت به‌خوبی دیده شود.',
  'Choose supported media with alternative text and a static fallback for GIFs.':
    'تصویر باید متن جایگزین داشته باشد. برای GIF، تصویر ثابت هم انتخاب کنید.',
  'Choose a desktop image for the main homepage slide.':
    'برای اسلایدر صفحهٔ نخست، تصویر دسکتاپ را انتخاب کنید.',
  'The campaign changed. Reload it before submitting.': 'کمپین تغییر کرده است. صفحه را تازه کنید.',
  'Only draft campaigns can be edited.': 'ویرایش برای پیش‌نویس در دسترس است.',
  'This transition is unavailable for the current campaign status.':
    'این عملیات برای وضعیت فعلی کمپین در دسترس نیست.',
};

export function campaignMessage(message: string, fallback: string) {
  return Object.hasOwn(messages, message) ? messages[message] : fallback;
}

async function readCampaignError(response: Response) {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: unknown };
  } | null;
  return typeof body?.error?.message === 'string' ? body.error.message : '';
}

function campaignErrorMessage(status: number, message: string) {
  if (message && Object.hasOwn(messages, message)) return messages[message];
  if (status === 400) return 'مقادیر واردشده را بررسی کنید.';
  if (status === 409) return 'کمپین تغییر کرده است. صفحه را تازه کنید و دوباره تلاش کنید.';
  if (status === 401 || status === 403) return 'دسترسی انجام این عملیات را ندارید.';
  return 'ثبت عملیات ممکن نشد. دوباره تلاش کنید.';
}

export async function campaignError(response: Response): Promise<string> {
  return campaignErrorMessage(response.status, await readCampaignError(response));
}

export async function campaignFormError(
  response: Response,
  fields: Readonly<Record<string, CampaignFieldError>>,
): Promise<CampaignFieldError | string> {
  const message = await readCampaignError(response);
  if (Object.hasOwn(fields, message)) return fields[message];
  return campaignErrorMessage(response.status, message);
}
