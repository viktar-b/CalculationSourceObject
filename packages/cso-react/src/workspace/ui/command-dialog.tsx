import { Autocomplete as AutocompletePrimitive } from '@base-ui/react/autocomplete';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cn } from 'cn';
import type { ReactNode } from 'react';

function CommandDialog({
  open,
  onOpenChange,
  title,
  closeLabel = 'Close command palette',
  initialFocus,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly closeLabel?: string;
  readonly initialFocus?: DialogPrimitive.Popup.Props['initialFocus'];
  readonly children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          data-slot="command-dialog-backdrop"
          className="fixed inset-0 z-[75] bg-black/30 backdrop-blur-[1px] transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0"
        />
        <DialogPrimitive.Viewport
          data-slot="command-dialog-viewport"
          className="fixed inset-0 z-[80] flex items-start justify-center overflow-hidden px-3 pt-[min(14vh,6rem)] pb-4"
        >
          <DialogPrimitive.Popup
            data-slot="command-dialog-popup"
            initialFocus={initialFocus}
            className="relative flex max-h-[min(34rem,calc(100dvh-8rem))] w-full max-w-xl flex-col border border-border bg-popover font-mono text-popover-foreground shadow-xl transition-[transform,opacity] duration-150 outline-none data-ending-style:-translate-y-2 data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:-translate-y-2 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
          >
            <DialogPrimitive.Title className="sr-only">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close className="sr-only">
              {closeLabel}
            </DialogPrimitive.Close>
            {children}
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const CommandAutocomplete = AutocompletePrimitive.Root;
const CommandCollection = AutocompletePrimitive.Collection;
const useCommandFilter = AutocompletePrimitive.useFilter;

function CommandInputGroup({
  className,
  ...props
}: AutocompletePrimitive.InputGroup.Props) {
  return (
    <AutocompletePrimitive.InputGroup
      data-slot="command-input-group"
      className={cn(
        'relative flex items-center gap-2 border-b border-border bg-popover px-3',
        className,
      )}
      {...props}
    />
  );
}

function CommandInput({
  className,
  ...props
}: AutocompletePrimitive.Input.Props) {
  return (
    <AutocompletePrimitive.Input
      data-slot="command-input"
      className={cn(
        'h-11 w-full border-0 bg-transparent text-xs text-popover-foreground outline-none placeholder:text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

function CommandList({
  className,
  ...props
}: AutocompletePrimitive.List.Props) {
  return (
    <AutocompletePrimitive.List
      data-slot="command-list"
      className={cn('py-1.5', className)}
      {...props}
    />
  );
}

function CommandGroup({
  className,
  ...props
}: AutocompletePrimitive.Group.Props) {
  return (
    <AutocompletePrimitive.Group
      data-slot="command-group"
      className={cn('not-last:mb-1', className)}
      {...props}
    />
  );
}

function CommandGroupLabel({
  className,
  ...props
}: AutocompletePrimitive.GroupLabel.Props) {
  return (
    <AutocompletePrimitive.GroupLabel
      data-slot="command-group-label"
      className={cn(
        'px-3 py-1.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase select-none',
        className,
      )}
      {...props}
    />
  );
}

function CommandItem({
  className,
  ...props
}: AutocompletePrimitive.Item.Props) {
  return (
    <AutocompletePrimitive.Item
      data-slot="command-item"
      className={cn(
        'group flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs leading-snug outline-none select-none [scroll-margin-block:0.25rem] data-highlighted:bg-accent data-highlighted:text-accent-foreground',
        className,
      )}
      {...props}
    />
  );
}

function CommandEmpty({
  className,
  ...props
}: AutocompletePrimitive.Empty.Props) {
  return (
    <AutocompletePrimitive.Empty
      data-slot="command-empty"
      className={cn(
        'px-4 py-8 text-center text-xs text-muted-foreground empty:hidden',
        className,
      )}
      {...props}
    />
  );
}

export {
  CommandAutocomplete,
  CommandCollection,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandInputGroup,
  CommandItem,
  CommandList,
  useCommandFilter,
};
