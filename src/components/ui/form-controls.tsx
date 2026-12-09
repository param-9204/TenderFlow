import * as React from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import * as SelectPrimitive from '@radix-ui/react-select';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { Check, ChevronDown, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';

const field =
  'w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm placeholder:text-faint transition-colors hover:border-faint focus:border-ink focus:outline-none focus-visible:outline-none disabled:bg-sunken disabled:text-muted disabled:hover:border-border-strong aria-invalid:border-danger';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(field, 'h-9', className)} {...props} />,
);
Input.displayName = 'Input';

/** Password field with a show/hide toggle. Use for every password input. */
export const PasswordInput = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  ({ className, ...props }, ref) => {
    const [visible, setVisible] = React.useState(false);
    return (
      <div className="relative">
        <input ref={ref} type={visible ? 'text' : 'password'} className={cn(field, 'h-9 pr-10', className)} {...props} />
        <button
          type="button"
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted hover:text-ink"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';

export const Textarea =React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(field, 'min-h-20', className)} {...props} />,
);
Textarea.displayName = 'Textarea';

export interface SelectOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  value: string | null | undefined;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  onBlur?: () => void;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

// Radix reserves '' for "no value"; an option whose value is '' (e.g. "All categories") is mapped to this key.
const EMPTY_OPTION = '__empty__';

/** Themed dropdown (Radix Select): keyboard, type-ahead and screen-reader support built in. */
export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  ({ value, onValueChange, options, placeholder = 'Select…', disabled, id, name, className, onBlur, ...aria }, ref) => {
    const current = value ?? '';
    const hasEmptyOption = options.some((o) => o.value === '');
    // Keep a value that is not in the list (old data) visible instead of showing a blank field.
    const items = current === '' || options.some((o) => o.value === current) ? options : [...options, { value: current, label: current }];
    const radixValue = current === '' ? (hasEmptyOption ? EMPTY_OPTION : '') : current;

    return (
      <SelectPrimitive.Root
        value={radixValue}
        onValueChange={(v) => onValueChange(v === EMPTY_OPTION ? '' : v)}
        disabled={disabled}
        name={name}
      >
        <SelectPrimitive.Trigger
          ref={ref}
          id={id}
          onBlur={onBlur}
          className={cn(
            field,
            'flex h-9 items-center justify-between gap-2 py-0 text-left data-[placeholder]:text-faint data-[state=open]:border-ink',
            className,
          )}
          {...aria}
        >
          <span className="min-w-0 truncate"><SelectPrimitive.Value placeholder={placeholder} /></span>
          <SelectPrimitive.Icon asChild>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={4}
            collisionPadding={8}
            className="z-[60] max-h-[min(var(--radix-select-content-available-height),320px)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-border bg-surface text-sm shadow-lg"
          >
            <SelectPrimitive.Viewport className="p-1">
              {items.map((o) => (
                <SelectPrimitive.Item
                  key={o.value || EMPTY_OPTION}
                  value={o.value === '' ? EMPTY_OPTION : o.value}
                  disabled={o.disabled}
                  className="relative flex cursor-pointer items-center rounded py-1.5 pr-8 pl-2.5 text-ink outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:text-faint data-[highlighted]:bg-accent-soft data-[state=checked]:font-medium"
                >
                  <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex">
                    <Check className="h-4 w-4" aria-hidden />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    );
  },
);
Select.displayName = 'Select';

/** Select bound to react-hook-form. */
export function FormSelect<T extends FieldValues>({
  control,
  name,
  disabled,
  ...rest
}: { control: Control<T>; name: Path<T> } & Omit<SelectProps, 'value' | 'onValueChange' | 'onBlur' | 'name'>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field: f }) => (
        <Select ref={f.ref} name={f.name} value={f.value as string | undefined} onValueChange={f.onChange} onBlur={f.onBlur} disabled={disabled ?? f.disabled} {...rest} />
      )}
    />
  );
}
Select.displayName = 'Select';

export interface MultiSelectProps {
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  onBlur?: () => void;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
}

/**
 * Dropdown with a checkbox per option (Radix Dropdown Menu): stays open while ticking, keyboard and screen-reader
 * support built in. The value keeps the order of the options list.
 */
export const MultiSelect = React.forwardRef<HTMLButtonElement, MultiSelectProps>(
  ({ value, onValueChange, options, placeholder = 'Select…', disabled, id, className, onBlur, ...aria }, ref) => {
    const selected = new Set(value);
    const chosen = options.filter((o) => selected.has(o.value));
    const toggle = (v: string, on: boolean) => {
      const next = new Set(selected);
      if (on) next.add(v);
      else next.delete(v);
      onValueChange(options.map((o) => o.value).filter((x) => next.has(x)));
    };

    return (
      <DropdownPrimitive.Root modal={false} onOpenChange={(open) => !open && onBlur?.()}>
        <DropdownPrimitive.Trigger
          ref={ref}
          id={id}
          disabled={disabled}
          className={cn(field, 'flex min-h-9 items-center justify-between gap-2 py-1.5 text-left data-[state=open]:border-ink', className)}
          {...aria}
        >
          <span className="flex min-w-0 flex-wrap gap-1">
            {chosen.length === 0 ? <span className="text-faint">{placeholder}</span> : chosen.map((o) => (
              <span key={o.value} className="rounded bg-sunken px-1.5 py-0.5 text-xs font-medium">{o.label}</span>
            ))}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        </DropdownPrimitive.Trigger>
        <DropdownPrimitive.Portal>
          <DropdownPrimitive.Content
            align="start"
            sideOffset={4}
            collisionPadding={8}
            className="z-[60] max-h-80 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-md border border-border bg-surface p-1 text-sm shadow-lg"
          >
            {options.map((o) => (
              <DropdownPrimitive.CheckboxItem
                key={o.value}
                checked={selected.has(o.value)}
                disabled={o.disabled}
                onCheckedChange={(c) => toggle(o.value, c === true)}
                onSelect={(e) => e.preventDefault()}
                className="relative flex cursor-pointer items-center rounded py-1.5 pr-2.5 pl-8 text-ink outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:text-faint data-[highlighted]:bg-accent-soft data-[state=checked]:font-medium"
              >
                <span className="absolute left-2 flex h-4 w-4 items-center justify-center rounded border border-faint data-[state=checked]:border-ink data-[state=checked]:bg-ink" data-state={selected.has(o.value) ? 'checked' : 'unchecked'}>
                  <DropdownPrimitive.ItemIndicator><Check className="h-3 w-3 text-white" aria-hidden /></DropdownPrimitive.ItemIndicator>
                </span>
                {o.label}
              </DropdownPrimitive.CheckboxItem>
            ))}
          </DropdownPrimitive.Content>
        </DropdownPrimitive.Portal>
      </DropdownPrimitive.Root>
    );
  },
);
MultiSelect.displayName = 'MultiSelect';

function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-medium', className)} {...props} />;
}

export const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'h-4 w-4 shrink-0 rounded border border-faint bg-surface data-[state=checked]:border-ink data-[state=checked]:bg-ink data-[state=checked]:text-white disabled:opacity-40',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="flex items-center justify-center">
      <Check className="h-3 w-3" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = 'Checkbox';

interface FieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}

export function Field({ label, htmlFor, required, error, hint, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span className="text-danger-ink"> *</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
