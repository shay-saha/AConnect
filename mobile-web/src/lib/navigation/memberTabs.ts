export type MemberTabKey = "feed" | "group" | "friends";

export type MemberTabItem = {
  key: MemberTabKey;
  href: string;
  label: string;
};

export const MEMBER_TABS: MemberTabItem[] = [
  { key: "feed", href: "/feed", label: "Feed" },
  { key: "group", href: "/groups", label: "My Group" },
  { key: "friends", href: "/friends", label: "Friends" },
];

export const resolveAuthenticatedRoute = (hasMembership: boolean): string => {
  return hasMembership ? "/feed" : "/join";
};

export const getActiveMemberTab = (pathname: string): MemberTabKey | null => {
  if (pathname === "/feed") return "feed";
  if (pathname === "/groups") return "group";
  if (pathname === "/friends") return "friends";
  return null;
};

export const shouldShowMemberTabs = (pathname: string): boolean => {
  return getActiveMemberTab(pathname) !== null;
};
