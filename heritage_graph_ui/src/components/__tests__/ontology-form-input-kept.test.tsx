// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";
import type { OntologyClass } from "@/lib/ontology/types";

const store = new Map<string, unknown>();
const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  router: { push: () => {}, replace: () => {} },
}));
const auth = vi.hoisted(() => ({ session: { data: null as unknown, status: "authenticated" } }));
const apiFetchJson = vi.hoisted(() => vi.fn());

vi.mock("idb-keyval", () => ({
  get: async (key: string) => store.get(key),
  set: async (key: string, value: unknown) => void store.set(key, value),
  del: async (key: string) => void store.delete(key),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/contribute/deity",
  useRouter: () => nav.router,
  useSearchParams: () => nav.params,
}));
vi.mock("next-auth/react", () => ({ useSession: () => auth.session }));
vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  apiFetchJson,
}));
vi.mock("@/lib/contributor-consent", () => ({ fetchContributorConsent: async () => null }));
vi.mock("@/lib/ontology/OntologyProvider", () => {
  const value = {
    registry: { schema_version: "test", classes: {} },
    schemaVersion: "test",
    getOntologyClass: () => undefined,
  };
  return { useOntology: () => value };
});

import OntologyForm from "@/components/ontology-form";

const deity = {
  key: "deity",
  label: "Deity",
  labelPlural: "Deities",
  description: "",
  classUri: "x:Deity",
  icon: "box",
  apiEndpoint: "/cidoc/deities/",
  category: "places",
  sections: [{ key: "basic", label: "Basic" }],
  fields: [{ key: "name", label: "Name", type: "text", section: "basic", order: 1, required: true }],
} as unknown as OntologyClass;

const DRAFT_KEY = "heritagegraph:ontologyFormDraft:v1:a@example.org:deity:new";

function signIn(accessToken: string) {
  auth.session = {
    data: { accessToken, user: { email: "a@example.org" } },
    status: "authenticated",
  };
}

const ui = () => (
  <NextIntlClientProvider locale="en" messages={en}>
    <OntologyForm ontologyClass={deity} apiBaseUrl="http://api.test" />
  </NextIntlClientProvider>
);
const nameField = (root: HTMLElement) => root.querySelector<HTMLInputElement>("#field-name")!;
const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

describe("OntologyForm keeps what was typed", () => {
  beforeEach(() => {
    store.clear();
    apiFetchJson.mockReset().mockResolvedValue({ results: [] });
    nav.params = new URLSearchParams();
    signIn("one");
  });
  afterEach(cleanup);

  it("survives a refreshed session and a changed query string", async () => {
    const { container, rerender } = render(ui());
    await wait(50);
    fireEvent.change(nameField(container), { target: { value: "Taleju" } });

    signIn("two");
    rerender(ui());
    await wait(50);
    expect(nameField(container).value).toBe("Taleju");

    nav.params = new URLSearchParams("step=basic");
    rerender(ui());
    await wait(800);
    expect(nameField(container).value).toBe("Taleju");
    expect(store.get(DRAFT_KEY)).toMatchObject({ formData: { name: "Taleju" } });
  });

  it("restores a saved draft instead of overwriting it", async () => {
    store.set(DRAFT_KEY, { formData: { name: "Kumari" }, schemaVersion: "test", savedAt: "" });
    const { container } = render(ui());
    await waitFor(() => expect(nameField(container).value).toBe("Kumari"));
  });

  it("does not reload a record being edited when the token is refreshed", async () => {
    apiFetchJson.mockResolvedValue({ id: 7, name: "Taleju" });
    nav.params = new URLSearchParams("id=7");
    const { container, rerender } = render(ui());
    await waitFor(() => expect(nameField(container).value).toBe("Taleju"));
    fireEvent.change(nameField(container), { target: { value: "Taleju Bhawani" } });
    signIn("two");
    rerender(ui());
    await wait(50);
    expect(nameField(container).value).toBe("Taleju Bhawani");
  });
});
