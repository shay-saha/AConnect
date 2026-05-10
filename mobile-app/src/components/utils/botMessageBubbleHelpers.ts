/** Return whether the bot loading placeholder should be rendered. */
export const shouldRenderBotLoadingState = (isLoading: boolean): boolean => {
  return isLoading;
};

/** Build the touchable props used for optional long-press handling on bot bubbles. */
export const getBotTouchableProps = (onLongPress?: () => void) => {
  return {
    onLongPress,
    delayLongPress: 500,
    activeOpacity: 0.8,
    disabled: !onLongPress,
  };
};
