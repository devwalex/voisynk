// Small numbers as words, for sentences such as "one of six".
const table = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** The word for a whole number up to ten; the digits beyond that. */
export const numberWord = (n: number) => table[n] ?? String(n);
