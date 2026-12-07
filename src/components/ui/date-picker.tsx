import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { DayPicker } from 'react-day-picker';
import { format, isValid, parse } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { cn } from '@/lib/utils';
import { Select } from './form-controls';

// Values are wall-clock strings, the same as native inputs: 'yyyy-MM-dd' and "yyyy-MM-dd'T'HH:mm".
// Timezone conversion stays where it was (lib/dates.ts).
const DATE_FMT = 'yyyy-MM-dd';
const DATETIME_FMT = "yyyy-MM-dd'T'HH:mm";
const DEFAULT_TIME = '12:00';

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

function toDate(value: string | null | undefined, fmt: string): Date | undefined {
  if (!value) return undefined;
  const d = parse(value, fmt, new Date());
  return isValid(d) ? d : undefined;
}

const trigger =
  'flex h-9 w-full items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-left text-sm transition-colors hover:border-faint focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted aria-invalid:border-danger data-[state=open]:border-ink';

const calendarClasses = {
  root: 'relative w-fit',
  months: 'flex',
  month: 'space-y-2',
  month_caption: 'flex h-8 items-center px-1',
  caption_label: 'text-sm font-semibold text-ink',
  nav: 'absolute top-0 right-0 flex gap-1',
  button_previous: 'grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink disabled:opacity-40',
  button_next: 'grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink disabled:opacity-40',
  month_grid: 'border-collapse',
  weekdays: 'flex',
  weekday: 'w-9 pb-1 text-center text-[11px] font-medium tracking-wide text-faint uppercase',
  weeks: '',
  week: 'flex',
  day: 'p-0.5 text-center text-sm',
  day_button:
    'grid h-8 w-8 place-items-center rounded-md text-ink transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent-strong',
  today: '[&>button]:font-semibold [&>button]:ring-1 [&>button]:ring-inset [&>button]:ring-accent-strong',
  selected: '[&>button]:bg-ink [&>button]:text-white [&>button]:hover:bg-ink [&>button]:ring-0',
  outside: '[&>button]:text-faint',
  disabled: '[&>button]:cursor-not-allowed [&>button]:text-faint [&>button]:opacity-50 [&>button]:hover:bg-transparent',
  hidden: 'invisible',
  focused: '',
  chevron: '',
};

const navComponents = {
  Chevron: ({ orientation }: { orientation?: 'left' | 'right' | 'up' | 'down' }) =>
    orientation === 'left' ? <ChevronLeft className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />,
};

interface BaseProps {
  value: string | null | undefined;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  onBlur?: () => void;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

function PickerShell({
  open, onOpenChange, label, hasValue, placeholder, disabled, id, className, onBlur, aria, triggerRef, children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  label: string;
  hasValue: boolean;
  placeholder: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  onBlur?: () => void;
  aria: Pick<BaseProps, 'aria-label' | 'aria-invalid' | 'aria-describedby'>;
  triggerRef: React.ForwardedRef<HTMLButtonElement>;
  children: React.ReactNode;
}) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) onBlur?.(); }}>
      <PopoverPrimitive.Trigger ref={triggerRef} id={id} type="button" disabled={disabled} className={cn(trigger, className)} {...aria}>
        <CalendarDays className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        <span className={cn('min-w-0 flex-1 truncate', !hasValue && 'text-faint')}>{hasValue ? label : placeholder}</span>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[60] rounded-lg border border-border bg-surface p-3 shadow-lg"
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function Footer({ onClear, onToday, onDone }: { onClear: () => void; onToday: () => void; onDone?: () => void }) {
  const btn = 'rounded-md px-2.5 py-1.5 text-[13px] font-medium hover:bg-sunken';
  return (
    <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
      <button type="button" className={cn(btn, 'text-muted')} onClick={onClear}>Clear</button>
      <div className="flex gap-1">
        <button type="button" className={cn(btn, 'text-ink')} onClick={onToday}>Today</button>
        {onDone && <button type="button" className="rounded-md bg-ink px-3 py-1.5 text-[13px] font-medium text-white hover:bg-ink/90" onClick={onDone}>Done</button>}
      </div>
    </div>
  );
}

/** Themed date picker. Value: 'yyyy-MM-dd' or ''. */
export const DatePicker = React.forwardRef<HTMLButtonElement, BaseProps>(
  ({ value, onChange, id, disabled, placeholder = 'Select date', className, onBlur, ...aria }, ref) => {
    const [open, setOpen] = React.useState(false);
    const selected = toDate(value, DATE_FMT);
    const pick = (d: Date | undefined) => { onChange(d ? format(d, DATE_FMT) : ''); setOpen(false); };

    return (
      <PickerShell
        open={open} onOpenChange={setOpen} label={selected ? format(selected, 'dd MMM yyyy') : ''} hasValue={!!selected}
        placeholder={placeholder} disabled={disabled} id={id} className={className} onBlur={onBlur} aria={aria} triggerRef={ref}
      >
        <DayPicker
          mode="single" selected={selected} onSelect={pick} defaultMonth={selected} showOutsideDays weekStartsOn={1}
          classNames={calendarClasses} components={navComponents}
        />
        <Footer onClear={() => pick(undefined)} onToday={() => pick(new Date())} />
      </PickerShell>
    );
  },
);
DatePicker.displayName = 'DatePicker';

/** Themed date + time picker (24 h, 5-minute steps). Value: "yyyy-MM-dd'T'HH:mm" or ''. */
export const DateTimePicker = React.forwardRef<HTMLButtonElement, BaseProps>(
  ({ value, onChange, id, disabled, placeholder = 'Select date and time', className, onBlur, ...aria }, ref) => {
    const [open, setOpen] = React.useState(false);
    const selected = toDate(value, DATETIME_FMT);
    const time = selected ? format(selected, 'HH:mm') : DEFAULT_TIME;
    const [hh, mm] = time.split(':');
    // Keep an existing minute that is not on the 5-minute grid (e.g. 15:07) selectable.
    const minutes = MINUTES.includes(mm) ? MINUTES : [...MINUTES, mm].sort();

    const emit = (day: Date | undefined, h = hh, m = mm) => onChange(day ? `${format(day, DATE_FMT)}T${h}:${m}` : '');

    return (
      <PickerShell
        open={open} onOpenChange={setOpen} label={selected ? format(selected, 'dd MMM yyyy, HH:mm') : ''} hasValue={!!selected}
        placeholder={placeholder} disabled={disabled} id={id} className={className} onBlur={onBlur} aria={aria} triggerRef={ref}
      >
        <DayPicker
          mode="single" selected={selected} onSelect={(d) => d && emit(d)} defaultMonth={selected} showOutsideDays weekStartsOn={1}
          classNames={calendarClasses} components={navComponents}
        />
        <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
          <span className="mr-auto text-[13px] font-medium text-muted">Time</span>
          <Select
            aria-label="Hour" className="w-[72px]" value={hh} disabled={!selected}
            onValueChange={(h) => emit(selected, h, mm)} options={HOURS.map((h) => ({ value: h, label: h }))}
          />
          <span className="text-muted" aria-hidden>:</span>
          <Select
            aria-label="Minute" className="w-[72px]" value={mm} disabled={!selected}
            onValueChange={(m) => emit(selected, hh, m)} options={minutes.map((m) => ({ value: m, label: m }))}
          />
        </div>
        <Footer
          onClear={() => { onChange(''); setOpen(false); }}
          onToday={() => emit(new Date())}
          onDone={() => setOpen(false)}
        />
      </PickerShell>
    );
  },
);
DateTimePicker.displayName = 'DateTimePicker';

type FormPickerProps<T extends FieldValues> = { control: Control<T>; name: Path<T> } & Omit<BaseProps, 'value' | 'onChange' | 'onBlur'>;

/** DatePicker bound to react-hook-form. */
export function FormDatePicker<T extends FieldValues>({ control, name, disabled, ...rest }: FormPickerProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field: f }) => (
        <DatePicker ref={f.ref} value={f.value as string | undefined} onChange={f.onChange} onBlur={f.onBlur} disabled={disabled ?? f.disabled} {...rest} />
      )}
    />
  );
}

/** DateTimePicker bound to react-hook-form. */
export function FormDateTimePicker<T extends FieldValues>({ control, name, disabled, ...rest }: FormPickerProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field: f }) => (
        <DateTimePicker ref={f.ref} value={f.value as string | undefined} onChange={f.onChange} onBlur={f.onBlur} disabled={disabled ?? f.disabled} {...rest} />
      )}
    />
  );
}
