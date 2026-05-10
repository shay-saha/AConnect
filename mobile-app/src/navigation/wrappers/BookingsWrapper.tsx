import React from "react";
import { useIsFocused } from "@react-navigation/native";
import BookingsScreen from "../../screens/BookingsScreen";

/**
 * Unmounts BookingsScreen when the tab loses focus.
 *
 * BookingsScreen runs a 60s polling interval (expireMyPendingBookings +
 * data refreshes) and registers multiple BackHandler listeners via plain
 * useEffect. Keeping it mounted in the background would waste network/CPU
 * and let its BackHandler listeners steal back presses from the active tab.
 *
 * Returning null on blur gives the same lifecycle as before the React
 * Navigation refactor (screen destroyed on tab switch).
 */
export default function BookingsWrapper() {
  const isFocused = useIsFocused();

  if (!isFocused) return null;

  return <BookingsScreen />;
}
