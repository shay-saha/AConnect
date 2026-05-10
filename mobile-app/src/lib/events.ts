type Listener = () => void;
const reminderListeners = new Set<Listener>();
const friendshipListeners = new Set<Listener>();

/**
 * Expose lightweight pub-sub hooks for reminder and friendship refreshes.
 */
export const events = {
    onRemindersChanged(fn: Listener): () => void {
        reminderListeners.add(fn);
        return () => reminderListeners.delete(fn);
    },
    emit() {
        reminderListeners.forEach((fn) => fn());
    },
    onFriendshipsChanged(fn: Listener): () => void {
        friendshipListeners.add(fn);
        return () => friendshipListeners.delete(fn);
    },
    emitFriendshipsChanged() {
        friendshipListeners.forEach((fn) => fn());
    },
};
