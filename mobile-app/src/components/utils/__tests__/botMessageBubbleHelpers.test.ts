import {
  getBotTouchableProps,
  shouldRenderBotLoadingState,
} from '../botMessageBubbleHelpers';

describe('botMessageBubbleHelpers', () => {
  it('returns loading state directly', () => {
    expect(shouldRenderBotLoadingState(true)).toBe(true);
    expect(shouldRenderBotLoadingState(false)).toBe(false);
  });

  it('disables long-press when callback is missing', () => {
    const props = getBotTouchableProps();
    expect(props.disabled).toBe(true);
    expect(props.delayLongPress).toBe(500);
    expect(props.activeOpacity).toBe(0.8);
    expect(props.onLongPress).toBeUndefined();
  });

  it('enables long-press when callback exists', () => {
    const onLongPress = jest.fn();
    const props = getBotTouchableProps(onLongPress);
    expect(props.disabled).toBe(false);
    expect(props.onLongPress).toBe(onLongPress);
  });
});
