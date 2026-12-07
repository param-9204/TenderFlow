import * as React from 'react';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import { cn } from '@/lib/utils';

/** Shared anchored panel (menus, notification list). Closes on outside click and Escape; keyboard accessible. */
export function Popover({ trigger, children, align = 'end', className, open, onOpenChange }: {
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <DropdownPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownPrimitive.Trigger asChild>{trigger}</DropdownPrimitive.Trigger>
      <DropdownPrimitive.Portal>
        <DropdownPrimitive.Content
          align={align}
          sideOffset={6}
          className={cn('z-50 w-80 rounded-lg border border-border bg-surface shadow-lg', className)}
        >
          {children}
        </DropdownPrimitive.Content>
      </DropdownPrimitive.Portal>
    </DropdownPrimitive.Root>
  );
}

/** A focusable row inside a Popover; activates on click or Enter. */
export function PopoverItem({ className, onSelect, children }: { className?: string; onSelect: () => void; children: React.ReactNode }) {
  return (
    <DropdownPrimitive.Item
      onSelect={onSelect}
      className={cn('block w-full cursor-pointer px-3 py-2 text-left outline-none hover:bg-bg data-[highlighted]:bg-bg', className)}
    >
      {children}
    </DropdownPrimitive.Item>
  );
}

/** Full-width selectable row for lists inside dialogs, search results, etc. */
export const ListButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }>(
  ({ className, active, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn('flex w-full items-start justify-between gap-2 rounded px-3 py-2 text-left text-sm hover:bg-bg focus-visible:bg-bg', active && 'bg-bg', className)}
      {...props}
    />
  ),
);
ListButton.displayName = 'ListButton';
