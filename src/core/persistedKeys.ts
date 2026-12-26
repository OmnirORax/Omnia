/** A persisted schema's key list must cover every typed field, including optional
 * ones. Adding a field without enrolling it fails the required typecheck. */
export function persistedKeys<T>(){
 return <const K extends readonly (keyof T & string)[]>(keys:K & (Exclude<keyof T,K[number]> extends never?unknown:{missing:Exclude<keyof T,K[number]>})):readonly string[]=>keys;
}
