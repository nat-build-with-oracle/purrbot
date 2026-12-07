// The six Siamese of the newer looks (assets/cats, drawn by Codex), in cat.tsx's order. A desk's cat is model.ts
// catOf(session id); `point` is its point colour (ears, mask, tail), cat.tsx's coat for that cat.
import seal from "../assets/cats/seal.jpg";
import chocolate from "../assets/cats/chocolate.jpg";
import blue from "../assets/cats/blue.jpg";
import lilac from "../assets/cats/lilac.jpg";
import flame from "../assets/cats/flame.jpg";
import cream from "../assets/cats/cream.jpg";

export const CATS = [
  { src: seal, name: "seal point", point: "#3b2a21" },
  { src: chocolate, name: "chocolate point", point: "#6b4a36" },
  { src: blue, name: "blue point", point: "#586678" },
  { src: lilac, name: "lilac point", point: "#978b9c" },
  { src: flame, name: "flame point", point: "#cc6f3e" },
  { src: cream, name: "cream point", point: "#c9a273" },
];
// a Siamese body is cream, its points dark
export const BODY = "#f1e6d4";
