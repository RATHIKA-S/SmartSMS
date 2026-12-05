import { notFound } from "next/navigation";
import { Auth } from "../../components/auth";
import { Overview } from "../../components/overview";
import { Compose, History, InboxPage } from "../../components/messages";
import {
  Devices,
  Keys,
  Pair,
  Profile,
  SettingsPage,
} from "../../components/admin";
const pages = {
  login: <Auth register={false} />,
  register: <Auth register />,
  send: <Compose />,
  messages: <History />,
  inbox: <InboxPage />,
  devices: <Devices />,
  pair: <Pair />,
  keys: <Keys />,
  analytics: <Overview analytics />,
  settings: <SettingsPage />,
  profile: <Profile />,
};
export const dynamicParams = false;
export function generateStaticParams() {
  return Object.keys(pages).map((view) => ({ view }));
}
export default async function Page({
  params,
}: {
  params: Promise<{ view: string }>;
}) {
  const { view } = await params;
  if (!Object.hasOwn(pages, view)) notFound();
  return pages[view as keyof typeof pages];
}
