import { DatePicker, type DatePickerProps } from 'antd';
import dayjs from 'dayjs';
import { useId, useRef, useState, type AriaAttributes, type FormEvent, type KeyboardEvent, type ReactElement } from 'react';

import { usePreferences } from '../../common/preferences/context';
import styles from './DateField.module.css';

const DATE_FORMAT = 'YYYY-MM-DD';
const DATE_TIME_FORMAT = 'YYYY-MM-DD[T]HH:mm';
const DAY_STEP: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
type PickerDate = NonNullable<DatePickerProps['pickerValue']>;

function createPickerDate(value?: string): PickerDate {
  // Ant Design normalizes instances from the application's pinned Day.js version.
  return dayjs(value) as unknown as PickerDate;
}

interface DateFieldProps extends Pick<AriaAttributes, 'aria-describedby' | 'aria-invalid' | 'aria-label' | 'aria-labelledby'> {
  value: string;
  onChange(value: string): void;
  className?: string;
  id?: string;
  name?: string;
  title?: string;
  required?: boolean;
  disabled?: boolean;
  withTime?: boolean;
}

export function DateField({ value, onChange, className, withTime, required, disabled, ...props }: DateFieldProps): ReactElement {
  const { locale } = usePreferences();
  const panelId = useId();
  const inputId = props.id ?? `${panelId}-input`;
  const activeDay = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [panelDate, setPanelDate] = useState<PickerDate>();
  const [activeDate, setActiveDate] = useState<PickerDate>();
  const [datePanel, setDatePanel] = useState(true);
  const parsed = value ? createPickerDate(value) : null;
  const date = parsed?.isValid() ? parsed : null;
  const withSeconds = withTime && /T\d\d:\d\d:\d\d/.test(value);
  const outputFormat = withTime ? (withSeconds ? `${DATE_TIME_FORMAT}:ss` : DATE_TIME_FORMAT) : DATE_FORMAT;
  const displayFormat = withTime ? (withSeconds ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD HH:mm') : DATE_FORMAT;

  function updateValue(next: string): void {
    if (next !== value) onChange(next);
  }

  function onTextInput(event: FormEvent<HTMLSpanElement>): void {
    if (!(event.target instanceof HTMLInputElement) || event.target.id !== inputId) return;
    const text = withTime ? event.target.value.replace(' ', 'T') : event.target.value;
    const next = createPickerDate(text);
    if (!text || (next.isValid() && next.format(outputFormat) === text)) updateValue(text);
  }

  function changeOpen(next: boolean): void {
    setOpen(next);
    if (!next) {
      setActiveDate(undefined);
      setPanelDate(undefined);
      setDatePanel(true);
    }
  }

  function onCalendarKey(event: KeyboardEvent<HTMLSpanElement>): void {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      changeOpen(false);
      return;
    }
    if (!(event.target instanceof HTMLInputElement) || event.target.id !== inputId || !datePanel) return;

    const step = DAY_STEP[event.key];
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (step !== undefined && (activeDate || vertical)) {
      const next = (activeDate ?? panelDate ?? date ?? createPickerDate()).add(step, 'day');
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
      setPanelDate(next);
      setActiveDate(next);
    } else if (activeDate && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      activeDay.current?.click();
      setActiveDate(undefined);
    } else if (activeDate) {
      setActiveDate(undefined);
    }
  }

  const invalid = props['aria-invalid'] === true || props['aria-invalid'] === 'true';
  const calendarLabel = locale === 'en-US' ? 'Calendar' : '日历';

  return (
    <span
      className={[styles.control, className].filter(Boolean).join(' ')}
      data-date-field=""
      title={props.title}
      onInputCapture={onTextInput}
      onKeyDownCapture={onCalendarKey}
    >
      <DatePicker
        {...props}
        id={inputId}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        required={required}
        disabled={disabled}
        status={invalid ? 'error' : undefined}
        value={date}
        format={withTime ? [displayFormat, outputFormat] : displayFormat}
        showTime={withTime ? { showSecond: Boolean(withSeconds) } : undefined}
        showNow={!withTime}
        allowClear
        open={open}
        pickerValue={panelDate ?? date ?? createPickerDate()}
        onPickerValueChange={setPanelDate}
        onPanelChange={(_, mode) => {
          setDatePanel(mode === 'date');
          setActiveDate(undefined);
        }}
        onChange={(next) => updateValue(next?.format(outputFormat) ?? '')}
        onOpenChange={changeOpen}
        classNames={{
          root: styles.trigger,
          input: styles.input,
          suffix: styles.icon,
          popup: {
            root: withTime ? `${styles.popup} ${styles.popupWithTime}` : styles.popup,
            container: styles.popupSurface,
            content: styles.calendarContent,
            body: styles.calendarBody,
            item: styles.calendarCell
          }
        }}
        panelRender={(panel) => (
          <div id={panelId} role="dialog" aria-label={calendarLabel}>
            {panel}
            <span className={styles.announcement} role="status">
              {activeDate?.toDate().toLocaleDateString(locale, { dateStyle: 'full' })}
            </span>
          </div>
        )}
        cellRender={(current, { type, originNode }) =>
          type === 'date' && typeof current !== 'number' && activeDate?.isSame(current, 'day')
            ? <span ref={activeDay} className={styles.keyboardDay}>{originNode}</span>
            : originNode
        }
      />
    </span>
  );
}
