import { fireEvent, render, screen } from "@testing-library/react";
import OnboardingUpdateBanner from "@/components/onboarding/OnboardingUpdateBanner";

describe("OnboardingUpdateBanner", () => {
  it("does not render when hidden", () => {
    const { container } = render(
      <OnboardingUpdateBanner
        visible={false}
        onPress={jest.fn()}
        onDismiss={jest.fn()}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("fires press and dismiss handlers", () => {
    const onPress = jest.fn();
    const onDismiss = jest.fn();

    render(
      <OnboardingUpdateBanner
        visible
        onPress={onPress}
        onDismiss={onDismiss}
      />
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /Onboarding questions were updated/i,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss onboarding update" }));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
