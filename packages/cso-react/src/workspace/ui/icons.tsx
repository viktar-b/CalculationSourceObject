import type { ComponentProps } from 'react';

type IconProps = ComponentProps<'svg'>;

function baseIconProps(props: IconProps): IconProps {
  return {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    ...props,
  };
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <path d="M3.5 6 8 10.5 12.5 6" />
    </svg>
  );
}

export function ChevronUpIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <path d="M3.5 10 8 5.5 12.5 10" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <path d="M3.25 8.5 6.5 11.75 13 4.5" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <circle cx="7.25" cy="7.25" r="4.75" />
      <path d="m11 11 3 3" />
    </svg>
  );
}

export function SidebarIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <rect x="2" y="2.5" width="12" height="11" rx="1" />
      <path d="M6 2.5v11" />
    </svg>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <svg aria-hidden="true" {...baseIconProps(props)}>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    </svg>
  );
}
