import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { expect, it, vi } from 'vitest';

import { DateField } from '../src/pc/components/DateField';

it('navigates month boundaries by keyboard and closes the calendar with Escape', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const changed = vi.fn();
  function Form() {
    const [date, setDate] = useState('2024-02-22');
    return <form><label htmlFor="test-date">日期</label><DateField id="test-date" value={date} required onChange={(next) => {
      changed(next);
      setDate(next);
    }} /></form>;
  }

  try {
    await act(async () => root.render(<Form />));
    const input = host.querySelector<HTMLInputElement>('#test-date');
    if (!input) throw new Error('Missing date input');
    const press = async (key: string) => {
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
    };

    expect(input.required).toBe(true);
    await press('ArrowDown');
    await press('ArrowRight');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    await press('Escape');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(changed).not.toHaveBeenCalled();

    await press('ArrowDown');
    await press('ArrowRight');
    await press('Enter');
    expect(changed.mock.calls).toEqual([['2024-03-01']]);
    expect(input.value).toBe('2024-03-01');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    await act(async () => input.click());
    const calendar = document.getElementById(input.getAttribute('aria-controls') ?? '');
    const day = calendar?.querySelector<HTMLElement>('td[title="2024-03-15"]');
    if (!day) throw new Error('Missing calendar day');
    await act(async () => day.click());
    expect(input.value).toBe('2024-03-15');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setInputValue) throw new Error('Missing input value setter');
    await act(async () => {
      setInputValue.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    expect(input.value).toBe('');
    await press('ArrowDown');
    await press('ArrowRight');
    await press('Enter');
    expect(input.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('false');
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
