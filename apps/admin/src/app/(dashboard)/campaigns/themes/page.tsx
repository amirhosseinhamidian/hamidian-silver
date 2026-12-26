import { redirect } from 'next/navigation';
import { festivalThemesPath } from '@/lib/campaigns/campaign-routes';

export default function LegacyFestivalThemesPage() {
  redirect(festivalThemesPath);
}
