export const money = (n: number) => "₹" + (n / 100).toFixed(2);
export const short = (s: string) => "#" + s.slice(0, 7).toUpperCase();
