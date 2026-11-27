import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";

import bcrypt from "bcryptjs";

import { api } from "./api";
import { SignInSchema } from "./validations";

import { IAccountDoc } from "@/database/account.model";
import { IUserDoc } from "@/database/user.model";
import { ActionResponse } from "@/types/global";

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    GitHub,
    Google,
    Credentials({
      async authorize(credentials) {
        console.log("🔵 [AUTHORIZE] Начало. Получены credentials:", credentials);

        const validatedFields = SignInSchema.safeParse(credentials);

        if (!validatedFields.success) {
          console.log("🔴 [AUTHORIZE] Валидация НЕ пройдена:", validatedFields.error);
          return null;
        }

        const { email, password } = validatedFields.data;
        console.log("🟢 [AUTHORIZE] Валидация пройдена. Email:", email);

        try {
          const { data: existingAccount } = (await api.accounts.getByProviderId(
            email,
          )) as ActionResponse<IAccountDoc>;

          console.log("🔍 [AUTHORIZE] Результат поиска аккаунта:", existingAccount);

          if (!existingAccount) {
            console.log("🔴 [AUTHORIZE] Аккаунт НЕ найден в базе!");
            return null;
          }

          if (!existingAccount.password) {
            console.log("🔴 [AUTHORIZE] У аккаунта нет пароля (возможно, OAuth)!");
            return null;
          }

          const isValidPassword = await bcrypt.compare(
            password,
            existingAccount.password,
          );

          console.log("🔑 [AUTHORIZE] Пароль верный?", isValidPassword);

          if (!isValidPassword) {
            console.log("🔴 [AUTHORIZE] Неверный пароль!");
            return null;
          }

          const { data: existingUser } = (await api.users.getById(
            existingAccount.userId.toString(),
          )) as ActionResponse<IUserDoc>;

          console.log("👤 [AUTHORIZE] Результат поиска пользователя:", existingUser);

          if (!existingUser) {
            console.log("🔴 [AUTHORIZE] Пользователь НЕ найден по userId!");
            return null;
          }

          console.log("✅ [AUTHORIZE] Успешный вход! Возвращаем пользователя.");
          return {
            id: existingUser.id,
            name: existingUser.name,
            email: existingUser.email,
            image: existingUser.image,
          };
        } catch (error) {
          console.error("💥 [AUTHORIZE] КРИТИЧЕСКАЯ ОШИБКА:", error);
          return null;
        }
      },
    }),
  ],

  callbacks: {
    async signIn({ user, profile, account }) {
      console.log("🟡 [SIGNIN CALLBACK] account type:", account?.type);
      
      if (account?.type === "credentials") return true;
      if (!account?.provider) return false;

      const userInfo = {
        name: user.name!,
        email: user.email!,
        image: user.image!,
        username:
          account.provider === "github"
            ? (profile?.login as string)
            : (profile?.name as string),
      };

      const { success } = await api.auth.signInWithOAuth({
        provider: account.provider as "github" | "google",
        providerAccountId: account.providerAccountId,
        user: userInfo,
      });

      if (!success) return false;

      return true;
    },

    async jwt({ token, account }) {
      if (account) {
        const { success, data: existingAccount } =
          await api.accounts.getByProviderId(
            account.type === "credentials"
              ? token.email!
              : account.providerAccountId,
          );

        if (!success || !existingAccount) return token;

        const userId = existingAccount.userId;

        if (userId) token.sub = userId.toString();
      }

      //
      return token;
    },

    async session({ session, token }) {
      session.user.id = token.sub!;

      return session;
    },
  },
});