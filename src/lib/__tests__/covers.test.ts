import { describe, expect, it } from "vitest";
import { parseWikimediaPhotos, plainText, wikimediaFileNames } from "@/lib/covers-wikimedia";

const search = {
  query: {
    pages: [
      { title: "B", index: 2, pageimage: "Flag_of_X.svg" },
      { title: "A", index: 1, pageimage: "Beach_view.jpg" },
      { title: "D", index: 4, pageimage: "Portrait.jpg" },
      { title: "C", index: 3 },
      { title: "E", index: 5, pageimage: "Tiny.jpg" },
      { title: "F", index: 6, pageimage: "Evil.jpg" },
    ],
  },
};

const info = (name: string, over: Record<string, unknown> = {}) => ({
  title: `File:${name.replaceAll("_", " ")}`,
  imageinfo: [
    {
      thumburl: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}/1920px-${name}`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}`,
      width: 4000,
      height: 2000,
      mime: "image/jpeg",
      extmetadata: { Artist: { value: '<a href="x">Jane &amp; Co</a>' }, LicenseShortName: { value: "CC BY-SA 4.0" } },
      ...over,
    },
  ],
});

const infoJson = {
  query: {
    pages: [
      info("Portrait.jpg", { width: 1500, height: 3000 }),
      info("Beach_view.jpg"),
      info("Flag_of_X.svg", { mime: "image/svg+xml" }),
      info("Tiny.jpg", { width: 800, height: 400 }),
      info("Evil.jpg", { thumburl: "https://evil.example/a.jpg" }),
    ],
  },
};

describe("wikimedia covers", () => {
  it("orders file names by search index and skips pages without an image", () => {
    expect(wikimediaFileNames(search)).toEqual(["Beach_view.jpg", "Flag_of_X.svg", "Portrait.jpg", "Tiny.jpg", "Evil.jpg"]);
    expect(wikimediaFileNames({})).toEqual([]);
  });

  it("keeps only big landscape JPEGs on Wikimedia hosts", () => {
    const photos = parseWikimediaPhotos(wikimediaFileNames(search), infoJson);
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({
      kind: "photo",
      source: "wikimedia",
      id: "wm:Beach_view.jpg",
      color: null,
      author: "Jane & Co",
      license: "CC BY-SA 4.0",
      pageUrl: "https://commons.wikimedia.org/wiki/File:Beach_view.jpg",
    });
  });

  it("falls back to Wikimedia Commons when the artist is empty, and survives junk", () => {
    const j = { query: { pages: [info("Beach_view.jpg", { extmetadata: { Artist: { value: "<span></span>" } } })] } };
    const [p] = parseWikimediaPhotos(["Beach_view.jpg"], j);
    expect(p.author).toBe("Wikimedia Commons");
    expect(p.license).toBeUndefined();
    expect(parseWikimediaPhotos(["x.jpg"], "nope")).toEqual([]);
  });

  it("strips tags, decodes entities and caps length", () => {
    expect(plainText("<b>A&nbsp;&lt;B&gt;</b> &#169;")).toBe("A <B> ©");
    expect(plainText("x".repeat(200))).toHaveLength(80);
  });
});
