/**
 * Class strings for the DESIGN.md button and link treatments, applied on top
 * of the shadcn Button (which is not edited directly). Compose with `cn()`.
 *
 * Primary: solid foreground-colour surface, uppercase label-caps, hover to the
 * primary (cinnabar) colour. Secondary: transparent, 1px hairline, hover
 * border to foreground. Link: continuous 1px primary underline offset 3px,
 * hover text to primary.
 */
export const archivalPrimaryButton =
  'label-caps bg-foreground text-background shadow-none hover:bg-primary hover:text-primary-foreground';

export const archivalSecondaryButton =
  'label-caps border border-border bg-transparent text-foreground shadow-none hover:border-foreground hover:bg-transparent hover:text-foreground';

export const archivalTextLink =
  'text-foreground underline decoration-primary decoration-1 underline-offset-[3px] hover:text-primary';
