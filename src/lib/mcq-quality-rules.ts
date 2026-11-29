export const MCQ_QUALITY_AUDIT_RULES = [
  "Independently verify every question and its correct answer against the supplied course context and established academic principles; never blindly trust a printed key, an assumed answer, or a previous model output.",
  "All four MCQ options must match the exact grammatical and thematic category requested. Author/scholar questions must use only author names or citations; definition questions must use related concepts from the same subject area; year/number questions must use plausible values of the requested type.",
  "For EXCEPT, NOT, or 'which of the following is not' questions, make exactly three options valid positive examples of the requested category and exactly one option the exception. Assign the correct answer to that single odd option and verify that the negative wording and answer agree.",
  "Use realistic, topic-specific distractors similar in style and length to the correct choice. Avoid filler, generic defaults repeated across unrelated questions, unrelated options, duplicates, and multiple defensibly correct answers.",
  "If an answer or category match cannot be verified confidently, do not invent facts; replace the item with a different verifiable question or fail validation rather than returning an uncertain answer.",
].join("\n");
