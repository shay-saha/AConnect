import { fireEvent, render, screen } from "@testing-library/react";
import FriendsList from "@/components/friends/FriendsList";

describe("FriendsList", () => {
  it("renders pending requests and friends actions", () => {
    const onAccept = jest.fn();
    const onDecline = jest.fn();
    const onOpenChat = jest.fn();
    const onTogglePin = jest.fn();
    const onSetReminder = jest.fn();
    const onClearReminder = jest.fn();

    render(
      <FriendsList
        pendingRequests={[
          {
            friendshipId: "fr-1",
            requesterId: "u2",
            displayName: "Alice",
            status: "member",
            avatarUrl: null,
          },
        ]}
        friends={[
          {
            friendshipId: "fr-2",
            friendId: "u3",
            displayName: "Bob",
            conversationId: "u1__u3",
            pinned: true,
            lastInteractionAt: "2026-02-14T10:00:00.000Z",
            avatarUrl: null,
            status: null,
          },
        ]}
        onAccept={onAccept}
        onDecline={onDecline}
        onOpenChat={onOpenChat}
        onTogglePin={onTogglePin}
        onSetReminder={onSetReminder}
        onClearReminder={onClearReminder}
        reminderDaysByConversationId={{ u1__u3: 7 }}
        isReminderDue={() => true}
        busyRequestId={null}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    fireEvent.click(screen.getAllByRole("button", { name: /Bob/i })[0]);

    expect(onAccept).toHaveBeenCalledWith("fr-1");
    expect(onDecline).toHaveBeenCalledWith("fr-1");
    expect(onOpenChat).toHaveBeenCalledWith(
      expect.objectContaining({ friendshipId: "fr-2" })
    );

    fireEvent.click(screen.getByRole("button", { name: "Open actions for Bob" }));
    fireEvent.click(screen.getByRole("button", { name: "Unpin chat" }));
    expect(onTogglePin).toHaveBeenCalledWith(expect.objectContaining({ friendshipId: "fr-2" }));

    fireEvent.click(screen.getByRole("button", { name: "Open actions for Bob" }));
    fireEvent.click(screen.getByRole("button", { name: "Set reconnect reminder" }));
    expect(onSetReminder).toHaveBeenCalledWith(expect.objectContaining({ friendshipId: "fr-2" }));

    fireEvent.click(screen.getByRole("button", { name: "Open actions for Bob" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear reminder" }));
    expect(onClearReminder).toHaveBeenCalledWith(expect.objectContaining({ friendshipId: "fr-2" }));
  });

  it("renders empty friends state", () => {
    render(
      <FriendsList
        pendingRequests={[]}
        friends={[]}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
        onOpenChat={jest.fn()}
      />
    );

    expect(screen.getByText(/No friends yet/i)).toBeInTheDocument();
  });
});
