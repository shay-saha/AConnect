import { fireEvent, render, screen } from "@testing-library/react";
import ChatComposer from "@/components/chat/ChatComposer";

describe("ChatComposer", () => {
  it("shows text-only hint and no file/media attachment controls", () => {
    render(
      <ChatComposer
        value=""
        onChange={() => {}}
        onSend={() => {}}
        sending={false}
      />
    );

    expect(
      screen.getByText("Web chat supports text messages only.")
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/attach/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/upload/i)).not.toBeInTheDocument();
  });

  it("disables send button when input is empty", () => {
    render(
      <ChatComposer
        value="   "
        onChange={() => {}}
        onSend={() => {}}
        sending={false}
      />
    );

    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("calls onSend when valid text exists", () => {
    const onSend = jest.fn();
    render(
      <ChatComposer
        value="hello"
        onChange={() => {}}
        onSend={onSend}
        sending={false}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
