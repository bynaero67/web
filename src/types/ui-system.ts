import type { ReactNode } from 'react';

export type NaeroSize = 'xs' | 'sm' | 'md' | 'lg';

export type NaeroButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'success'
  | 'icon'
  | 'loading'
  | 'toggle'
  | 'split';

export type NaeroToggleVariant = 'compact' | 'standard' | 'large' | 'icon' | 'settings';

export type NaeroSliderMark = {
  value: number;
  label?: string;
};

export interface NaeroDropdownOption {
  value: string;
  label: string;
  description?: string;
  group?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export type NaeroInputState = 'default' | 'error' | 'success';

export type NaeroPlacement = 'top' | 'bottom' | 'left' | 'right';
