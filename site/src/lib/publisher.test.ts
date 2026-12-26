import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emailLink, html, publisher, publisherGate, unfilled } from "./publisher.ts";

const filled = { name: "A", status: { en: "B", fr: "B" }, address: "C", country: { en: "D", fr: "D" }, email: "e@example.com", phone: "1" };

describe("publisher", () => {
  it("names each fact still to fill in, a nested or empty one too", () => {
    assert.deepEqual(unfilled(filled), []);
    assert.deepEqual(unfilled({ ...filled, country: { en: "", fr: "D" } }), ["country.en"]);
    assert.deepEqual(unfilled({ ...filled, name: " " }), ["name"]);
    assert.deepEqual(unfilled({ name: "\u2047x\u2047" }), ["name"]);
  });

  it("does not ask for an address or a phone left empty", () => {
    assert.deepEqual(unfilled({ ...filled, address: "", phone: "" }), []);
    for (const fact of unfilled()) assert.ok(!["address", "phone"].includes(fact));
  });

  it("stops a production build while a fact is missing", () => {
    assert.throws(() => publisherGate({ VERCEL_ENV: "production" }, ["name"]), /name/);
    // Vercel, without saying which environment: treated as production.
    assert.throws(() => publisherGate({ PUBLISHER_GATE: "1" }, ["name"]), /publisher\.ts/);
  });

  it("lets previews, CI and a finished production build through", () => {
    publisherGate({ PUBLISHER_GATE: "1", VERCEL_ENV: "preview" }, ["name"]);
    publisherGate({ CI: "true" }, ["name"]);
    publisherGate({ PUBLISHER_GATE: "1", VERCEL_ENV: "production" }, []);
  });

  it("marks what is missing and escapes the rest", () => {
    assert.match(html("\u2047legal name\u2047"), /<mark[^>]*>\[legal name\]<\/mark>/);
    assert.equal(html("A & <B>"), "A &amp; &lt;B&gt;");
    assert.equal(html("**a** [b](/c/) [d](javascript:x)"), '<strong>a</strong> <a href="/c/">b</a> [d](javascript:x)');
    assert.equal(emailLink("e@example.com"), "[e@example.com](mailto:e@example.com)");
    assert.equal(emailLink("\u2047email\u2047"), "\u2047email\u2047");
    for (const v of [publisher.name, publisher.email]) assert.ok(!html(v).includes("\u2047"));
  });
});
