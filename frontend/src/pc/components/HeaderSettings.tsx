import { SettingOutlined } from '@ant-design/icons';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useRealtime } from '../../app/realtimeContext';
import { usePreferences } from '../../common/preferences/context';
import styles from './AppShell.module.css';
import { AwcpControls } from './AwcpControls';
import { McpConnection } from './McpConnection';
import { ModelProofControls } from './ModelProofControls';
import { RealtimeControls } from './RealtimeControls';

const subscribeWithoutRealtime = () => () => undefined;

export function HeaderSettings() {
  const { t } = usePreferences();
  const label = t('开发设置');
  const realtime = useRealtime();
  const updatesAvailable = useSyncExternalStore(
    realtime?.subscribe ?? subscribeWithoutRealtime,
    () => (realtime?.snapshot().pending ?? 0) > 0
  );
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent): void {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);

  return (
    <div ref={container} onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button
        ref={trigger}
        type="button"
        className={styles.settingsTrigger}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={updatesAvailable ? `${id}-updates` : undefined}
        title={updatesAvailable ? `${label} · ${t('有新数据')}` : label}
        onClick={() => setOpen((shown) => !shown)}
      >
        <SettingOutlined aria-hidden="true" />
        <span className={styles.settingsLabel}>{label}</span>
        {updatesAvailable && <span className={styles.settingsUpdateDot} aria-hidden="true" />}
      </button>
      {updatesAvailable && <span id={`${id}-updates`} hidden>{t('有新数据')}</span>}
      <section id={id} className={styles.settingsPanel} aria-label={label} hidden={!open}>
        <AwcpControls />
        <McpConnection onOpen={() => setOpen(false)} afterClose={() => trigger.current?.focus()} />
        {open && <ModelProofControls />}
        <RealtimeControls />
      </section>
    </div>
  );
}
