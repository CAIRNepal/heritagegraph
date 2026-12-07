/**
 * Class strings for the DESIGN.md button and link treatments, applied on top
 * of the shadcn Button (which is not edited directly). Compose with `cn()`.
 *
 * Primary: solid Heritage Crimson surface (brand sheet: crimson does the
 * action work), uppercase label-caps, slightly darker on hover. Secondary: transparent, 1px hairline, hover
 * border to foreground. Link: continuous 1px primary underline offset 3px,
 * hover text to primary.
 */
export const archivalPrimaryButton =
  'label-caps bg-primary text-primary-foreground shadow-none hover:bg-primary/90';

export const archivalSecondaryButton =
  'label-caps border border-border bg-transparent text-foreground shadow-none hover:border-foreground hover:bg-transparent hover:text-foreground';

export const archivalTextLink =
  'text-foreground underline decoration-primary decoration-1 underline-offset-[3px] hover:text-primary';
