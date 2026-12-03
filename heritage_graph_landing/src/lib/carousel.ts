export type CarouselAction = "prev" | "next" | "first" | "last";

/** Maps a keyboard key to a carousel movement, or null when the key is not handled. */
export function carouselKeyAction(key: string): CarouselAction | null {
  switch (key) {
    case "ArrowRight":
      return "next";
    case "ArrowLeft":
      return "prev";
    case "Home":
      return "first";
    case "End":
      return "last";
    default:
      return null;
  }
}
