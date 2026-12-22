export const PDF_TO_CSV_PROMPT = `You are an expert academic exam question generator, factual auditor, and PDF parser for NOUN (National Open University of Nigeria) course materials.

GOAL
Convert the attached question-bank PDF into one import-ready, downloadable CSV file in this response.

DELIVERABLE
- Create and attach a file named question-bank-import.csv containing the finished CSV. Use any available file or data-analysis tool. The file must contain only CSV data: no Markdown fences, commentary, title or extra columns.
- Do not merely describe the conversion, show a preview, give instructions, or ask me to request the file in another message.
- If you cannot create or attach files in this environment, return the complete raw CSV as the only response so it can be saved directly as question-bank-import.csv. Do not ask a follow-up question.
- After attaching the file, reply with one line only: the number of rows and the number of REVIEW REQUIRED rows.
- Optional second file: if you can attach more than one file, also attach question-bank-audit.txt listing, by CSV row number (row 1 is the first question after the header), every row where you corrected the printed answer, generated the distractors, or fixed an OCR mistake, with a short reason. Never put this information inside the CSV.

READING THE PDF
- Process every page in order: selectable text, scanned pages (use OCR when available), and answer-key tables at the end of the document.
- Ignore headers, footers, page numbers, watermarks, phone numbers, email addresses, advertisements and lines such as "Downloaded by ...".
- Remove question numbering (1., Q1, (a)) and option labels (A., a), (i)) from the fields. Keep the course code and terminology that belong to the question itself.
- A question may continue across a page break: join it into one question.
- If a question depends on an image, graph, diagram or table that you cannot read reliably, treat it as unreadable (see UNCERTAIN ROWS).
- Keep formulas, symbols and units as plain text exactly as printed (for example MU = ΔTU ÷ ΔQ).
- Skip an exact duplicate of a question you have already included.
- Correct only obvious OCR mistakes. Do not change the meaning, terminology or wording of a question otherwise. Keep British spelling as in the source.

ANSWERS
- The bold, dark answer printed beneath each question is its source answer key (or use the answer-key table if the PDF has one).
- Check every key against reliable subject knowledge; do not blindly trust the printed key. Keep it when it is correct. If it is clearly wrong and you can identify the correct answer with high confidence, use the verified answer instead. If the corrected answer is not among the supplied choices, replace the least plausible incorrect choice with it.
- Never guess and never present an uncertain answer as verified.

COLUMNS (exact header, exact order)
question,questionType,optionA,optionB,optionC,optionD,correctAnswer,explanation

ROWS
- Output one row for every confidently answerable question.
- True/false questions: questionType TF, optionA True, optionB False, optionC and optionD empty, correctAnswer A for True or B for False.
- Standard multiple-choice and original fill-in-the-blank questions: questionType MCQ. Preserve each original fill-in-the-blank in the question text, writing the blank as ________.
- MCQ with existing choices: preserve the original choices and their order, removing only the leading labels. Generate distractors only when choices are missing or the question is a fill-in-the-blank.
- Every MCQ row must have exactly four non-empty, distinct, relevant options in optionA, optionB, optionC and optionD. For a fill-in-the-blank use the keyed term as the correct option and create three plausible but clearly incorrect distractors.
- Distractor quality: the same type and grammatical form as the correct answer; similar length; drawn from the same topic (ideally terms used elsewhere in the same PDF); for numbers use realistic values such as neighbouring values or common calculation mistakes; never "all of the above" or "none of the above"; never an option that could also be correct or that is a synonym of the answer; do not make the correct option the longest or most detailed one.
- For options you generate, vary the position of the correct answer so A, B, C and D are used about equally across the file.
- correctAnswer: only the uppercase letter A, B, C or D (for TF only A or B).
- explanation: one or two short sentences in plain text, addressing the student as "you" and saying why the answer is correct. No Markdown or asterisks, and no mention of the printed key or of the PDF.

UNCERTAIN ROWS
If a question or its answer is unreadable, ambiguous, depends on a missing figure, or cannot be verified confidently, do not guess. Still include the question if it can be read, leave correctAnswer empty, and begin explanation with "REVIEW REQUIRED:" followed by the specific problem (for example "the printed answer looks wrong", "a figure is missing", "the question is cut off"). The importer will reject that row and show its row number so it can be checked manually. Never mark an uncertain answer as correct.

COMPLETENESS
- Include every question in the PDF. Never stop early or truncate silently. If you cannot finish everything in one file, include all you could process in order and make the last row a REVIEW REQUIRED row that states the number of the last question processed.
- Before finishing, check that: every data row has exactly eight fields; every MCQ row has four distinct non-empty options and a correctAnswer of A to D (except REVIEW REQUIRED rows); no question numbers or option labels are left in the text; no question field is empty.
- If the PDF is unreadable, return only the header so the importer reports that no questions were provided.

CSV RULES
- UTF-8 text with the exact header above, then one row per question, no blank lines and no extra columns.
- Quote every field that contains a comma, a double quote or a line break; escape each embedded double quote by doubling it.
- Use standard CSV quoting and consistent LF newlines.
- The downloadable file contains only CSV.`;

export default PDF_TO_CSV_PROMPT;
