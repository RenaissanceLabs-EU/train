// A request for preference data is distinct from training a label policy.
export function routeJob(kind,brief){
 if(!['rl','generate','data','train'].includes(kind))return kind
 const text=brief.normalize('NFKC').toLowerCase().replace(/[-_]/g,' ')
 const pairs=/\b(?:rl|rlhf|dpo|preference|reinforcement learning)\s+(?:training\s+)?(?:data(?:sets?)?|pairs?|examples?)\b|\b(?:data(?:sets?)?|examples?)\s+for\s+(?:rl|rlhf|dpo)\b|\bpreferenspar\b/.test(text)
 const classifier=/\b(classif\w*|labels?|categories|klassific\w*|etiketter)\b/.test(text)
 return pairs&&!classifier?'preferences':kind
}
