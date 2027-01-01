/**
 * Names a bill is written about under that no official record gives it. Kept
 * by hand and kept short: a name goes here only when it is in wide use and
 * means this one bill. An acronym that is also something else (IRA, ARPA) is
 * left out. Official short and popular titles need no entry; they are read
 * from the record.
 */
export const BILL_NICKNAMES: Record<string, string[]> = {
  // The 2025 budget reconciliation law. Its popular title in the record is "One Big Beautiful Bill Act".
  "119-hr-1": ["One Big Beautiful Bill", "Big Beautiful Bill", "OBBBA", "OBBB"],
  // Infrastructure Investment and Jobs Act.
  "117-hr-3684": ["Bipartisan Infrastructure Law", "bipartisan infrastructure bill", "IIJA"],
  // American Rescue Plan Act of 2021.
  "117-hr-1319": ["American Rescue Plan"],
  // The CHIPS Act of 2022 and the Research and Development, Competition, and Innovation Act, passed as one.
  "117-hr-4346": ["CHIPS and Science Act", "CHIPS Act"],
};
