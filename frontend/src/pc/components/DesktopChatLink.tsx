import { usePreferences } from '../../common/preferences/context';
import cutejIcon from '../assets/desktop/cutej.svg';
import zenmindIcon from '../assets/desktop/zenmind.svg';
import { useDemoSession } from '../hooks/useDemoSession';
import styles from './DesktopChatLink.module.css';

export function DesktopChatLink({ pageUrl, chatId }: { pageUrl: string; chatId?: string }) {
  const { locale, t } = usePreferences();
  const demo = useDemoSession();
  const brand = demo?.session.desktopBrand === 'zenmind' ? 'zenmind' : 'cutej';
  const query = new URLSearchParams(
    chatId ? { chatId } : { url: pageUrl, prompt: t('请协助我办理当前网页上的业务。') }
  );

  return (
    <a className={styles.link} href={`${brand}://chat?${query}`} aria-label={t('用桌面端办理')} title={t('办理')}>
      <span>{locale === 'en-US' ? 'Use' : '用'}</span>
      <img src={brand === 'zenmind' ? zenmindIcon : cutejIcon} width={22} height={22} alt="" />
      <span>{locale === 'en-US' ? 'to process' : '办理'}</span>
    </a>
  );
}
