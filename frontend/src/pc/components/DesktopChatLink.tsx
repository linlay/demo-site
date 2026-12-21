import { usePreferences } from '../../common/preferences/context';
import { useDemoSession } from '../hooks/useDemoSession';
import { getDesktopBrand } from '../service/desktopBrand';
import styles from './DesktopChatLink.module.css';

export function DesktopChatLink({ pageUrl, chatId }: { pageUrl: string; chatId?: string }) {
  const { locale, t } = usePreferences();
  const demo = useDemoSession();
  const brand = getDesktopBrand(demo?.session.desktopBrand);
  const query = new URLSearchParams(
    chatId ? { chatId } : { url: pageUrl, prompt: t('请协助我办理当前网页上的业务。') }
  );

  return (
    <a className={styles.link} href={`${brand.scheme}://chat?${query}`} aria-label={t('用桌面端办理')} title={t('办理')}>
      <span>{locale === 'en-US' ? 'Use' : '用'}</span>
      <img src={brand.icon} width={22} height={22} alt="" />
      <span>{locale === 'en-US' ? 'to process' : '办理'}</span>
    </a>
  );
}
