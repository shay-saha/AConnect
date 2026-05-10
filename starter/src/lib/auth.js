"use client";

import { account } from "./appwrite";
export { checkAdmin } from "./isAdmin";

export async function login(email, password) {
  if (!email || !password) {
    throw new Error("Email and password are required.");
  }

  return account.createEmailPasswordSession(email, password);
}

export async function logout() {
  return account.deleteSession("current");
}
