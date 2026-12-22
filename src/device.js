// phones and tablets get touch controls and lighter settings; add ?touch or ?lite to try them on a computer
const q = new URLSearchParams(location.search);
export const TOUCH = q.has('touch') || matchMedia('(pointer: coarse)').matches, LITE = q.has('lite') || TOUCH;
export const G = LITE ? { grass: .30, blade: 1.6, lod: [7, 32], far: 9, plants: .65, shadow: 1024, msaa: 2, px: 1.15e6, min: .3, shells: 16, tex: 512, sky: '_2k' } : { grass: 1, blade: 1, lod: [15, 52], far: 18, plants: 1, shadow: 2048, msaa: 4, px: 4.6e6, min: .5, shells: 34, tex: 4096, sky: '' };
