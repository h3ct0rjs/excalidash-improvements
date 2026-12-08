// The 404 scene: a robot looks into an empty bucket while a cloud rains
// 4s and 0s that land next to it. A server rack blinks on the left.

import {
  CLOUD,
  bigDigits,
  group,
  rect,
  sky,
  sprite,
  stars,
  text,
  type Sprite,
  type Star,
} from "./pixel";

const STARS: readonly Star[] = [
  [41, 2, 0],
  [61, 3, 1],
  [2, 19, 0],
  [1, 12, 2],
  [60, 16, 0],
  [33, 20, 1],
  [14, 20, 0],
  [39, 8, 0],
  [62, 25, 1],
  [1, 6, 0],
  [42, 27, 0],
  [26, 19, 0],
];

const RACK: Sprite = [
  "SSSSSSSSSS",
  "SNNNNNNNNS",
  "SNSNNGGGNS",
  "SNNNNNNNNS",
  "SSSSSSSSSS",
  "SNNNNNNNNS",
  "SNSNNGGGNS",
  "SNNNNNNNNS",
  "SSSSSSSSSS",
  "SNNNNNNNNS",
  "SNSNNGGGNS",
  "SNNNNNNNNS",
  "SSSSSSSSSS",
  "SNNNNNNNNS",
  "SNSNNGGGNS",
  "SNNNNNNNNS",
  "SSSSSSSSSS",
];

const ROBOT: Sprite = [
  ".....G.....",
  "..WWWWWWW..",
  ".WWWWWWWWG.",
  ".WNNNNNNNG.",
  ".WNNNCNCNG.",
  ".WNNNCNCNG.",
  ".WWWWWWWWG.",
  "...GGGGG...",
  ".WWWWWWWGG.",
  "WWWOOWWWGGW",
  "W.WWWWWWG.W",
  "G.WWWWWWG.G",
  "..WWWWWWG..",
  "...GG......",
  "...GG......",
  "..SSS......",
];

const BUCKET: Sprite = [
  "....GGGGG....",
  "..GG.....GG..",
  ".G.........G.",
  "OOOOOOOOOOOOO",
  "ONNNNNNNNNNND",
  "YONNNNNNNNNDD",
  "YOOOOOOOOOODD",
  ".YOOOOOOOODD.",
  ".YDDDDDDDDDD.",
  ".YOOOOOOOODD.",
  ".YOOOOOOOODD.",
  "..YOOOOOODD..",
];

export function scene404(): string {
  const rackX = 3;
  const rackY = 17;
  const robotX = 15;
  const robotY = 18;
  const led = (unit: number, colour: "L" | "Y" | "R", cls: string) =>
    group(cls, rect(rackX + 2, rackY + 2 + unit * 4, 1, 1, colour));

  return [
    sky(),
    stars(STARS),
    bigDigits("404", 4, 2, "O", "D"),

    // Rain first, so the cloud is drawn over the drops as they leave it.
    group("rain r1", text("4", 44, 12, "C")),
    group("rain r2", text("0", 49, 12, "C")),
    group("rain r3", text("4", 54, 12, "C")),
    group("drift", sprite(CLOUD, 41, 4)),

    // Ground, with what already fell lying on it.
    rect(0, 34, 64, 1, "S"),
    rect(0, 35, 64, 5, "N"),
    sprite(["S..S....S", "....S....", ".S.....S."], 5, 36),
    sprite(["S....S...", "...S....S"], 40, 37),

    sprite(RACK, rackX, rackY),
    led(0, "L", "led led1"),
    led(1, "L", "led led2"),
    led(2, "R", "led led3"),
    led(3, "Y", "led led4"),

    sprite(BUCKET, 29, 22),

    sprite(ROBOT, robotX, robotY),
    group("ant", rect(robotX + 5, robotY - 1, 1, 1, "R")),
    group(
      "lid",
      rect(robotX + 5, robotY + 4, 1, 1, "N"),
      rect(robotX + 7, robotY + 4, 1, 1, "N"),
    ),
    group("tap", sprite(["GG", "GG", "SSS"], robotX + 6, robotY + 13)),
    group("ask", text("?", 27, 18, "Y")),
  ].join("");
}
