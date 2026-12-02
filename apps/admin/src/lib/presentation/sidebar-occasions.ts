import {
  calendarDay,
  calendarDayMilliseconds,
  calendarParts,
  todayInTehran,
} from './dual-calendar';

type Occasion = Readonly<{ title: string; description: string }>;
type OccasionRow = readonly [monthDay: number, title: string, description: string];

const persianOccasions: readonly OccasionRow[] = [
  [101, 'نوروز', 'جشن آغاز بهار و سال نو ایرانی.'],
  [106, 'نوروز بزرگ (خردادسال)', 'ششمین روز نوروز و زادروز زرتشت در سنت زرتشتی.'],
  [113, 'روز طبیعت (سیزده‌به‌در)', 'پایان جشن‌های نوروزی با گردش در طبیعت.'],
  [119, 'فروردینگان', 'آیین یادکرد درگذشتگان و گرامی‌داشت فروهرها.'],
  [201, 'آغاز فصل گلاب‌گیری کاشان', 'آیین گل‌چینی و گلاب‌گیری در قمصر، نیاسر و کاشان.'],
  [202, 'روز معلم', 'روز قدردانی از آموزگاران و نقش آن‌ها در آموزش.'],
  [203, 'اردیبهشتگان', 'جشن اردیبهشت، در پیوند با راستی و آتش.'],
  [215, 'کومسای پیرشالیار', 'گرامیداشت آیین بهاریِ گردهمایی در هورامان.'],
  [225, 'بزرگداشت فردوسی و زبان فارسی', 'روز گرامی‌داشت سرایندهٔ شاهنامه و زبان فارسی.'],
  [306, 'خردادگان', 'جشن خرداد، در پیوند با آب، تندرستی و رسایی.'],
  [406, 'جشن نیلوفر', 'جشنی که بیرونی در آثارالباقیه از آن یاد کرده است.'],
  [413, 'تیرگان', 'جشن آب و باران که با روایت آرش کمانگیر پیوند دارد.'],
  [427, 'نوروز صیاد', 'گرامیداشت آیین آغاز چرخهٔ صید در روستای سلخ قشم.'],
  [507, 'امردادگان', 'جشن امرداد، در پیوند با گیاهان و جاودانگی.'],
  [517, 'نوروزبَل', 'جشن آغاز سال دیلمی در گیلان با افروختن آتش.'],
  [601, 'آذرجشن', 'یادآور آیین تاریخی افروختن آتش با فرارسیدن فصل سرد.'],
  [604, 'شهریورگان', 'جشن شهریور، در پیوند با شهریاری نیک.'],
  [631, 'فصل جشن خرمن', 'گرامیداشت پایان برداشت غلات و شالی در شمال ایران.'],
  [716, 'مهرگان', 'جشن پاییزیِ مهر و سپاسگزاری برای برداشت محصول.'],
  [720, 'بزرگداشت حافظ', 'روز گرامی‌داشت حافظ شیرازی و غزل‌های او.'],
  [721, 'مهرگان بزرگ', 'روز پایانی جشن شش‌روزهٔ مهرگان در روایت تاریخی.'],
  [801, 'فصل جشن انار هورامان', 'آیین شکرگزاری برداشت انار در روستاهای هورامان.'],
  [810, 'آبانگان', 'جشن پاسداشت آب و گرامی‌داشت آناهیتا.'],
  [812, 'تیرماه سیزده‌شو', 'آیین شب سیزدهم تیرماه تبری در مازندران.'],
  [909, 'آذرگان', 'جشن آذر در گرامی‌داشت آتش.'],
  [930, 'شب یلدا', 'شب‌نشینی خانوادگی در بلندترین شب سال.'],
  [1001, 'دیگان (خرم‌روز)', 'جشن آغاز دی‌ماه در گاه‌شماری سنتی ایران.'],
  [1008, 'دیگان', 'یکی از جشن‌های دی‌ماه برای گرامی‌داشت آفریدگار.'],
  [1014, 'سیرسور', 'آیین تاریخیِ خوردن خوراک با سیر در دی‌ماه.'],
  [1015, 'دیگان', 'یکی از جشن‌های دی‌ماه برای گرامی‌داشت آفریدگار.'],
  [1023, 'دیگان', 'یکی از جشن‌های دی‌ماه برای گرامی‌داشت آفریدگار.'],
  [1102, 'بهمنگان (بهمنجنه)', 'جشن بهمن، در پیوند با اندیشهٔ نیک و پاسداشت جانوران.'],
  [1110, 'جشن سده', 'جشن زمستانیِ افروختن آتش در دهم بهمن.'],
  [1115, 'عروسی پیرشالیار', 'گرامیداشت گردهمایی زمستانی و آیین دف‌نوازی هورامان.'],
  [1201, 'بهارجشن و کوسه‌برنشین', 'یادآور آیین تاریخی بدرقهٔ سرما و پیشواز روزهای گرم‌تر.'],
  [1205, 'سپندارمذگان (اسفندگان)', 'جشن سپندارمذ در گرامی‌داشت زمین و مهر.'],
];

const gregorianOccasions: readonly OccasionRow[] = [
  [101, 'آغاز سال نو میلادی', 'نخستین روز سال در تقویم میلادی.'],
  [214, 'ولنتاین', 'روزی برای ابراز محبت به عزیزان.'],
  [308, 'روز جهانی زن', 'روز گرامی‌داشت دستاوردها و حقوق زنان.'],
  [320, 'روز جهانی شادی', 'روزی برای توجه به شادی و رفاه در زندگی.'],
  [515, 'روز جهانی خانواده', 'روزی برای توجه به نقش خانواده در جامعه.'],
  [516, 'روز بین‌المللی پسر', 'روزی برای توجه به سلامت و رشد پسران.'],
  [730, 'روز جهانی دوستی', 'روزی برای گرامی‌داشت دوستی و همدلی.'],
  [1005, 'روز جهانی معلم', 'روز قدردانی از معلمان در سراسر جهان.'],
  [1011, 'روز جهانی دختر', 'روزی برای پاسداشت حقوق و فرصت‌های دختران.'],
  [1031, 'هالووین', 'جشن پاییزیِ لباس‌های فانتزی و کدوهای چراغ‌دار.'],
  [1111, 'جشن خرید ۱۱.۱۱ (روز مجردها)', 'مناسبت خرید آنلاین که از چین رواج پیدا کرد.'],
  [1119, 'روز بین‌المللی مردان', 'روزی برای توجه به سلامت و نقش مردان در جامعه.'],
  [1120, 'روز جهانی کودک', 'روز جهانی پاسداشت حقوق و رفاه کودکان.'],
  [1225, 'کریسمس', 'جشن میلاد عیسی مسیح در سنت کلیساهای غربی.'],
  [1231, 'شب سال نو میلادی', 'آخرین شب سال میلادی و پیشواز اول ژانویه.'],
];

const seasonalOccasions = [
  [2, 10, 14, 'گاهنبار میدیوزرم', 'گاهنبار میانهٔ بهار و پاسداشت آفرینش آسمان.'],
  [4, 8, 12, 'گاهنبار میدیوشهم', 'گاهنبار تابستانی و پاسداشت آفرینش آب.'],
  [6, 21, 25, 'گاهنبار پیتیشهیم', 'گاهنبار پایان تابستان و پاسداشت آفرینش زمین.'],
  [7, 20, 24, 'گاهنبار ایاثرم', 'گاهنبار پاییزی و پاسداشت آفرینش گیاهان.'],
  [10, 10, 14, 'گاهنبار میدیارم', 'گاهنبار زمستانی و پاسداشت آفرینش جانوران.'],
  [12, 25, 29, 'گاهنبار همسپتمدم', 'گاهنبار پایان سال و پاسداشت آفرینش انسان.'],
] as const;

const iranCalendarLabels = {
  daughter: {
    title: 'روز دختر در ایران',
    description: 'گرامیداشت دختران در سالروز ولادت حضرت معصومه.',
  },
  son: { title: 'روز پسر در ایران', description: 'گرامیداشت پسران در سالروز ولادت امام جواد.' },
  mother: {
    title: 'روز مادر و روز زن در ایران',
    description: 'گرامیداشت مادران و زنان در زادروز حضرت زهرا.',
  },
  father: { title: 'روز پدر در ایران', description: 'گرامیداشت پدران در سالروز ولادت امام علی.' },
} satisfies Record<string, Occasion>;

// Civil dates verified against the corresponding annual Iranian calendars (see design notes).
const iranCalendarDays: Readonly<Record<number, keyof typeof iranCalendarLabels>> = {
  14050130: 'daughter',
  14050909: 'mother',
  14050929: 'son',
  14051002: 'father',
  14060119: 'daughter',
  14060828: 'mother',
  14060918: 'son',
  14060921: 'father',
};

export function sidebarOccasionsForDate(now: Date): Occasion[] {
  const today = todayInTehran(now);
  const { year, month, day } = calendarParts(today, 'persian');
  const gregorian = calendarParts(today, 'gregory');
  const weekday = new Date(today).getUTCDay();
  const occasions: Occasion[] = [];
  const iranCalendarDay = iranCalendarDays[year * 10_000 + month * 100 + day];
  if (iranCalendarDay) occasions.push(iranCalendarLabels[iranCalendarDay]);

  for (const [key, title, description] of persianOccasions) {
    if (key === month * 100 + day) occasions.push({ title, description });
  }
  if (month === 12 && weekday === 2 && day >= 21) {
    const nextNowruz = calendarDay('persian', year + 1, 1, 1);
    if (nextNowruz !== null) {
      const lastDay = nextNowruz - calendarDayMilliseconds;
      const daysSinceWednesday = (new Date(lastDay).getUTCDay() + 4) % 7;
      if (today === lastDay - (daysSinceWednesday + 1) * calendarDayMilliseconds) {
        occasions.push({
          title: 'چهارشنبه‌سوری',
          description: 'جشن آتش در شب آخرین چهارشنبهٔ سال.',
        });
      }
    }
  }

  for (const [key, title, description] of gregorianOccasions) {
    if (key === gregorian.month * 100 + gregorian.day) occasions.push({ title, description });
  }
  if (weekday === 0 && gregorian.month === 5 && gregorian.day >= 8 && gregorian.day <= 14) {
    occasions.push({
      title: 'روز مادر در آمریکا',
      description: 'روز قدردانی از مادران در دومین یکشنبهٔ مه.',
    });
  }
  if (weekday === 0 && gregorian.month === 6 && gregorian.day >= 15 && gregorian.day <= 21) {
    occasions.push({
      title: 'روز پدر در آمریکا',
      description: 'روز قدردانی از پدران در سومین یکشنبهٔ ژوئن.',
    });
  }
  if (gregorian.month >= 11) {
    const novemberFirst = Date.UTC(gregorian.year, 10, 1);
    const daysUntilThursday = (4 - new Date(novemberFirst).getUTCDay() + 7) % 7;
    const thanksgiving = novemberFirst + (daysUntilThursday + 21) * calendarDayMilliseconds;
    if (today === thanksgiving + calendarDayMilliseconds) {
      occasions.push({
        title: 'بلک فرایدی',
        description: 'مناسبت خرید در جمعهٔ پس از روز شکرگزاری آمریکا.',
      });
    }
    if (today === thanksgiving + 4 * calendarDayMilliseconds) {
      occasions.push({
        title: 'سایبر ماندی',
        description: 'مناسبت خرید آنلاین پس از بلک فرایدی.',
      });
    }
  }

  for (const [seasonMonth, start, end, title, description] of seasonalOccasions) {
    if (month === seasonMonth && day >= start && day <= end) occasions.push({ title, description });
  }

  return occasions;
}
