import { useCurrentUser } from '../../app/currentUserContext';
import { usePreferences } from '../../common/preferences/context';
import styles from './PageAccessNotice.module.css';

export interface PageUserChoice {
  id: string;
  name: string;
  responsibilities?: string[];
}

export function PageAccessNotice({
  title,
  message,
  users = [],
  navigate
}: {
  title?: string;
  message?: string;
  users?: PageUserChoice[];
  navigate(path: string): void;
}) {
  const identity = useCurrentUser();
  const { t } = usePreferences();
  return (
    <section role="alert" className={styles.notice}>
      <h2>{title ?? t('当前用户无法查看此页面')}</h2>
      {message && <p>{message}</p>}
      {(!identity || users.length === 0) && <p>{t('请在右上角切换账户。')}</p>}
      <div className={styles.actions}>
        {identity && users.map((user) => (
          <button key={user.id} type="button" onClick={() => identity.changeUser(user.id)}>
            {t('切换为')} {user.name}
            {!!user.responsibilities?.length && `（${user.responsibilities.map(t).join(' · ')}）`}
          </button>
        ))}
        <button type="button" onClick={() => navigate('/scenes/O01')}>{t('返回工作台')}</button>
      </div>
    </section>
  );
}
