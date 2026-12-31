'use client';

import * as React from 'react';
import AddOutlined from '@mui/icons-material/AddOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import EditOutlined from '@mui/icons-material/EditOutlined';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { decodeEndpoint, resolverEndpoint } from '@/lib/upstream-config';
import { useEngineLanguage } from './workspace';

export function ListenerAddresses({ addresses, onChange, disabled }: {
  addresses: string[];
  onChange: (addresses: string[]) => void;
  disabled: boolean;
}) {
  const { label } = useEngineLanguage();
  const heading = React.useId();
  const invalidMessage = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const addRef = React.useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = React.useState<number>();
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState('');
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing, selected]);

  function open(index?: number) {
    setSelected(index);
    setValue(index === undefined ? '' : addresses[index]);
    setError('');
    setEditing(true);
  }

  function close() {
    addRef.current?.focus();
    setEditing(false);
    setError('');
  }

  function confirm(event: React.FormEvent) {
    event.preventDefault();
    const draft = value.trim();
    const parts = decodeEndpoint('udp', draft);
    // Keep an existing spelling intact when confirming an unchanged address.
    if (selected !== undefined && draft === addresses[selected]) {
      close();
      return;
    }
    const normalized = parts.port && resolverEndpoint('udp', parts).endpoint;
    if (!normalized) {
      setError(label('یک نشانی IPv4 یا IPv6 با پورت وارد کنید', 'Enter an IPv4 or IPv6 address with a port'));
      return;
    }
    if (addresses.some((address, index) => {
      const current = decodeEndpoint('udp', address);
      return index !== selected && current.port && resolverEndpoint('udp', current).endpoint === normalized;
    })) {
      setError(label('این نشانی در فهرست هست', 'That address is already in the list'));
      return;
    }
    onChange(selected === undefined ? [...addresses, draft] : addresses.map((address, index) => index === selected ? draft : address));
    close();
  }

  return <section className="dwd-listener-addresses" aria-labelledby={heading}>
    <div className="dwd-listener-row-title">
      <h4 id={heading}>{label('نشانی‌های دیگر', 'Additional addresses')}</h4>
      <Button ref={addRef} className="dwd-small-action" disabled={disabled} onClick={() => open()}>
        <AddOutlined aria-hidden="true" />{label('افزودن نشانی', 'Add address')}
      </Button>
    </div>
    {addresses.length > 0 && <ul className="dwd-listener-list">{addresses.map((address, index) =>
      <li key={`${address}:${index}`}>
        <bdi dir="ltr">{address}</bdi>
        <div className="dwd-listener-controls">
          <Button className="dwd-icon-button" disabled={disabled || editing}
            aria-label={`${label('ویرایش', 'Edit')} ${address}`} onClick={() => open(index)}><EditOutlined aria-hidden="true" /></Button>
          <Button className="dwd-icon-button" variant="destructive" disabled={disabled || editing}
            aria-label={`${label('حذف', 'Remove')} ${address}`} onClick={() => {
              onChange(addresses.filter((_, position) => position !== index));
              addRef.current?.focus();
            }}><DeleteOutline aria-hidden="true" /></Button>
        </div>
      </li>
    )}</ul>}
    {editing && <form className="dwd-listener-editor" onSubmit={confirm}>
      <label>{label('نشانی و پورت', 'Address and port')}
        <Input ref={inputRef} dir="ltr" spellCheck={false} value={value} placeholder="127.0.0.1:5353"
          aria-invalid={!!error} aria-describedby={error ? invalidMessage : undefined}
          disabled={disabled} onChange={event => { setValue(event.target.value); setError(''); }} />
      </label>
      {error && <p id={invalidMessage} role="alert">{error}</p>}
      <div>
        <Button type="submit" variant="default" disabled={disabled || !value.trim()}>{label('ثبت در پیش‌نویس', 'Add to draft')}</Button>
        <Button onClick={close}>{label('انصراف', 'Cancel')}</Button>
      </div>
    </form>}
  </section>;
}
