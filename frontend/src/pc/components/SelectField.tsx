import { Select } from 'antd';
import type { ReactElement } from 'react';

import styles from './SelectField.module.css';

interface SelectFieldProps<Value extends string> {
  label: string;
  value: Value;
  options: { value: Value; label: string }[];
  onChange(value: Value): void;
}

export function SelectField<Value extends string>({ label, value, options, onChange }: SelectFieldProps<Value>): ReactElement {
  return (
    <Select<Value>
      aria-label={label}
      value={value}
      options={options}
      onChange={onChange}
      showSearch={false}
      virtual={false}
      popupMatchSelectWidth={false}
      listHeight={232}
      classNames={{ root: styles.control, popup: { root: styles.popup, listItem: styles.option } }}
    />
  );
}
