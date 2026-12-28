const on = new URLSearchParams(globalThis.location?.search ?? "").has("math")

const REPLY = String.raw`

先看斜率，它说的是旋钮拧一点、输出变多少：

\[
\text{斜率}=\frac{\Delta y}{\Delta w_2}
=\frac{\text{输出变化量}}{\text{旋钮变化量}}
\]

代进数字：

\[
\frac{0.06}{0.01}=\boxed{6}
\]

行内的写法也一样：\(w_2^{(t+1)} = w_2^{(t)} - \eta\,g\)，或者 $y_i = x_i^2$。

$$
L=\frac{1}{N}\sum_{i=1}^{N}\left(y_i-\hat{y}_i\right)^2+\lambda\sum_{j}w_j^2+\mu\sum_{k}\left|b_k\right|+\nu\sum_{m}c_m^4
$$

价钱照旧：$5 到 $10。代码里也不动：$\x60PATH\x60 与 \x60$x$\x60。写错的保留原文：$\frac{1$。
`.replaceAll("\\x60", "`")

export const demoReplyMath = (turn: number, total: number): string => (on && turn === total ? REPLY : "")
