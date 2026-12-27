import { describe, expect, it } from "vitest";

import { isProvider, isSelfHosted, keyFromForm } from "./model-keys";

describe("model keys", () => {
  it("knows the providers keys can be set for", () => {
    expect(isProvider("openai")).toBe(true);
    expect(isProvider("acme")).toBe(false);
    expect(isSelfHosted("ollama")).toBe(true);
    expect(isSelfHosted("anthropic")).toBe(false);
  });

  it("reads a key, or an Ollama server, from its form", () => {
    expect(keyFromForm("openai", { apiKey: " sk-proj-12345678 " })).toEqual({
      body: { apiKey: "sk-proj-12345678" },
    });
    expect(keyFromForm("openai", { apiKey: "short" })).toEqual({
      error: "Paste the whole API key.",
    });
    expect(
      keyFromForm("ollama", {
        baseUrl: "https://ollama.example.com/",
        apiKey: "",
      }),
    ).toEqual({
      body: { baseUrl: "https://ollama.example.com" },
    });
    expect(
      keyFromForm("ollama", {
        baseUrl: "http://localhost:11434",
        apiKey: "ollama-key-1",
      }),
    ).toEqual({
      body: { baseUrl: "http://localhost:11434", apiKey: "ollama-key-1" },
    });
    expect(keyFromForm("ollama", { baseUrl: "ollama.local" })).toMatchObject({
      error: expect.stringContaining("https://"),
    });
    expect(
      keyFromForm("ollama", {
        baseUrl: "https://o.example.com",
        apiKey: "abc",
      }),
    ).toMatchObject({
      error: expect.stringContaining("leave it empty"),
    });
  });
});
