export function normalizeStudyMarkdown(content: string) {
  return content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      if (/^#{1,6}\s+/.test(trimmed)) return trimmed;

      const boldHeading = trimmed.match(/^(\*\*|__)(.+?)(?:\*\*|__)$/);
      const candidate = boldHeading?.[2]?.trim() ?? "";
      if (candidate) {
        const numberMatch = candidate.match(/^(\d+(?:\.\d+)*)/);
        const subTopic = numberMatch
          ? !numberMatch[1].endsWith(".0")
          : /^[a-z]\)/i.test(candidate);
        return `${subTopic ? "###" : "##"} ${candidate}`;
      }

      return line;
    })
    .join("\n");
}
