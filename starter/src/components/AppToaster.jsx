"use client";

import { GoeyToaster } from "goey-toast";

export default function AppToaster() {
  return (
    <GoeyToaster
      position="top-center"
      theme="dark"
      offset="20px"
      gap={12}
      bounce={0.25}
      spring
    />
  );
}
