export type Saying = {
  quote: string;
  author: string;
};

export const FAMOUS_SAYINGS: Saying[] = [
  {
    quote:
      "Success is not final, failure is not fatal. It is the courage to continue that counts.",
    author: "Winston Churchill",
  },
  {
    quote:
      "Let me not then die ingloriously and without a struggle, but let me first do some great thing that shall be told among men hereafter.",
    author: "Homer's Iliad (Hector)",
  },
  {
    quote: "Study the past, if you would define the future.",
    author: "Confucius",
  },
  {
    quote: "All are architects of fate, working in these walls of time.",
    author: "Henry Wadsworth Longfellow",
  },
  {
    quote: "Let us all for death prepare, or the last great journey fare.",
    author: "Ramayana",
  },
];

type PickIndexInput = {
  previousIndex: number | null;
  total: number;
  random?: () => number;
};

export const pickNextSayingIndex = ({
  previousIndex,
  total,
  random = Math.random,
}: PickIndexInput): number => {
  if (total <= 1) return 0;
  const candidate = Math.floor(random() * total);
  if (previousIndex === null || previousIndex < 0 || previousIndex >= total) {
    return candidate;
  }
  if (candidate !== previousIndex) {
    return candidate;
  }
  return (candidate + 1) % total;
};
