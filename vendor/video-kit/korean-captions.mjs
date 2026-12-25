/**
 * Where a Korean caption may break. The kit cuts Chinese by words that lean on
 * a neighbor (its particles) and treats Korean, whose words have spaces,
 * as if any space were as good as another: "파는 사람 / 중 정말". These say which
 * words lean on the one before or after them, and after which a thought ends.
 */

/** 중, 수, 것, 때문에… and helping verbs (있다, 않다): never first in a caption */
const NOUNS =
  '중|수|것|거|때|때문|뿐|만큼|대로|등|후|뒤|동안|정도|채|줄|명|개|번|살|마리|인해|통해|위해|대해|의해|위한|대한|따르면'
const ENDS = '[은는이가을를에의도만과와로]|까지|부터|입니다|이다|이에요|예요'
export const LEANS_BACK = new RegExp(
  `^(?:(?:${NOUNS})(?:$|${ENDS})|있|없|않|싶|못하|주세요|주십시오|마세요)`,
)

/** 그, 한, 다른, 더… : never last in a caption */
export const LEANS_FORWARD =
  /^(?:그|이|저|한|두|세|네|몇|여러|다른|모든|각|매|약|더|가장|매우|정말|아주|너무|잘|못|안|새|첫|제|내|및|또는|그리고|하지만|그러나|그래서)$/

/** a verb that closes its clause: the best place */
export const CLOSES = /(?:고|며|면|서|해|지만|는데|니까|도록|다|요)$/

/** a noun with its particle: a fair place */
export const PARTICLE = /(?:[은는이가을를의도만와과로]|에서?|에게|부터|까지|처럼)$/
