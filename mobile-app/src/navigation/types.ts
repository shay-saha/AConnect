import type { NavigatorScreenParams } from "@react-navigation/native";

export type MainTabParamList = {
  Feed: { focusPostId?: string } | undefined;
  Group: undefined;
  Friends: undefined;
  Bookings: undefined;
};

export type RootStackParamList = {
  MainTabs:
    | NavigatorScreenParams<MainTabParamList>
    | { startOnboarding: boolean }
    | undefined;
  Settings: undefined;
  EditProfile: undefined;
  ViewProfile: { userId: string };
  AdminChat: { userId: string };
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
