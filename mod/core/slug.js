const maxLength = 40;

/** @param {string} title @param {string} fallback */
export const slugify = (title, fallback) => {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cut = slug.slice(0, maxLength).replace(/-+$/g, "");
  return cut === "" ? fallback : cut;
};
