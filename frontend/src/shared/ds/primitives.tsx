import { Badge, Button, Card, type BadgeProps, type ButtonProps, type CardProps } from '@mantine/core';
import type { ComponentPropsWithoutRef } from 'react';

// Thin themed wrappers: the app imports these, never Mantine primitives directly.
export function DvButton(props: ButtonProps & ComponentPropsWithoutRef<'button'>) {
  return <Button {...props} />;
}

export function DvBadge(props: BadgeProps) {
  return <Badge {...props} />;
}

export function DvCard(props: CardProps) {
  return <Card {...props} />;
}
