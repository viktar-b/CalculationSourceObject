import { Accordion as AccordionPrimitive } from '@base-ui/react/accordion';
import { cn } from 'cn';

function Accordion({
  className,
  ...props
}: AccordionPrimitive.Root.Props<string>) {
  return (
    <AccordionPrimitive.Root
      data-slot="accordion"
      className={cn('flex min-w-0 flex-col', className)}
      {...props}
    />
  );
}

function AccordionItem({ className, ...props }: AccordionPrimitive.Item.Props) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn(
        'min-w-0 border-b border-sidebar-border/70 last:border-b-0',
        className,
      )}
      {...props}
    />
  );
}

function AccordionHeader({
  className,
  ...props
}: AccordionPrimitive.Header.Props) {
  return (
    <AccordionPrimitive.Header
      data-slot="accordion-header"
      className={cn('flex min-w-0', className)}
      {...props}
    />
  );
}

function AccordionTrigger({
  className,
  ...props
}: AccordionPrimitive.Trigger.Props) {
  return (
    <AccordionPrimitive.Trigger
      data-slot="accordion-trigger"
      className={cn(
        'group flex w-full min-w-0 cursor-pointer items-center gap-1.5 px-3 py-2 text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase transition-colors outline-none select-none hover:bg-sidebar-accent/70 hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-sidebar-ring/60 focus-visible:ring-inset',
        className,
      )}
      {...props}
    />
  );
}

function AccordionPanel({
  className,
  ...props
}: AccordionPrimitive.Panel.Props) {
  return (
    <AccordionPrimitive.Panel
      data-slot="accordion-panel"
      className={cn(
        'h-[var(--accordion-panel-height)] min-w-0 overflow-hidden transition-[height] duration-150 ease-out data-ending-style:h-0 data-starting-style:h-0',
        className,
      )}
      {...props}
    />
  );
}

export {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
};
