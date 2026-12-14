const needleAt = (turn) => {
  const angle = turn * Math.PI * 2;
  const [x, y] = DIAL;
  return [x, y, angle];
};
const alias = (a) => { const o = a; return o; };
console.log(needleAt.toString());
console.log(alias.toString());
