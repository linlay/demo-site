import { Button, Switch } from 'antd';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ModelProofSettings } from '@app/api';
import { usePreferences } from '../../common/preferences/context';
import { useDemoSession } from '../hooks/useDemoSession';
import { ModelProofSettingsService } from '../service/modelProofSettings';
import styles from './ModelProofControls.module.css';

export function ModelProofControls() {
  const demo = useDemoSession();
  const api = demo?.session.mcpAvailable ? demo.api : undefined;
  const service = useMemo(() => api && new ModelProofSettingsService(api), [api]);
  const { t } = usePreferences();
  const id = useId();
  const key = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<ModelProofSettings>();
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!service) return;
    let active = true;
    service
      .load()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {
        if (active) setError('无法读取模型校验设置，请重试。');
      });
    return () => {
      active = false;
    };
  }, [attempt, service]);

  if (!service) return null;
  const save = async () => {
    if (!settings || !key.current || saving) return;
    setSaving(true);
    setError('');
    const request = service.toggle(settings, key.current.value);
    key.current.value = '';
    setConfirm(false);
    try {
      setSettings(await request);
    } catch (failure) {
      // A lost response may follow a committed write. Read back before retry.
      setSettings(undefined);
      setError(failure instanceof Error ? failure.message : '无法保存模型校验设置，请重试。');
      setAttempt((n) => n + 1);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.controls}>
      {settings ? (
        <>
          <div className={styles.row}>
            <span>{t('MCP 模型校验')}</span>
            <Switch
              size="small"
              aria-label={t('MCP 模型校验')}
              aria-describedby={id}
              checked={settings.enabled}
              loading={saving}
              disabled={saving || !settings.adminConfigured || (!settings.enabled && !settings.trustConfigured)}
              onChange={() => {
                setError('');
                setConfirm(!confirm);
              }}
            />
          </div>
          <div id={id}>
            {settings.enabled
              ? t('全站所有工具调用均须提供有效证明，且提供方与上游模型须在白名单内。')
              : t('全站工具调用跳过模型校验，仍需原有授权。')}{' '}
            {t('仅站点管理员可切换，下次调用生效。')}
          </div>
          {!settings.trustConfigured && (
            <div className={styles.warning} role="status">
              {t(settings.enabled ? '信任配置异常，当前拒绝所有工具调用。' : '模型证明信任配置缺失或无效，无法开启。')}
            </div>
          )}
          {!settings.adminConfigured && <div>{t('未配置站点管理密钥，仅可查看。')}</div>}
          {confirm && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <input
                type="password"
                ref={key}
                required
                maxLength={256}
                autoComplete="off"
                autoFocus
                aria-label={t('站点管理密钥')}
                placeholder={t('站点管理密钥')}
              />
              <div className={styles.actions}>
                <Button size="small" onClick={() => setConfirm(false)}>
                  {t('取消')}
                </Button>
                <Button size="small" type="primary" htmlType="submit">
                  {t(settings.enabled ? '确认关闭' : '确认开启')}
                </Button>
              </div>
            </form>
          )}
        </>
      ) : (
        !error && <div role="status">{t('正在读取模型校验设置…')}</div>
      )}
      {error && (
        <div role="alert" className={styles.warning}>
          {t(error)}
          {!settings && (
            <Button
              size="small"
              onClick={() => {
                setError('');
                setAttempt(attempt + 1);
              }}
            >
              {t('重试')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
