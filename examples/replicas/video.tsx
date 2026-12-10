/**
 * Twenty published figures (Nature, Science; CC BY) redrawn with ReelGraph to find what it cannot do yet.
 * The data are synthetic (data/make.py, data/make2.py); only the design is copied. See REPLICAS.md for the comparison.
 */
import { defineVideo, layer, scene } from 'reelgraph';
import { vaccine } from './r01_vaccine';
import { solar } from './r02_solar';
import { hydrogen } from './r03_hydrogen';
import { blackhole } from './r04_blackhole';
import { arabia } from './r05_arabia';
import { insects } from './r06_insects';
import { myelin } from './r07_myelin';
import { training } from './r08_training';
import { gendergap } from './r09_gendergap';
import { iodine } from './r10_iodine';
import { fjord } from './r11_fjord';
import { nets } from './r12_nets';
import { mito } from './r13_mito';
import { lung } from './r14_lung';
import { crc } from './r15_crc';
import { matgen } from './r16_matgen';
import { alan } from './r17_alan';
import { limb } from './r18_limb';
import { pontic } from './r19_pontic';
import { lunar } from './r20_lunar';

const full = { x: 40, y: 20, w: 1200, h: 680 };
const show = (id: string, label: string) => scene({ label, duration: 60, background: '#ffffff', layers: { figure: layer(id, full) } });

export default defineVideo({
  name: '复刻期刊图',
  width: 1280,
  height: 720,
  fps: 30,
  assets: { vaccine, solar, hydrogen, blackhole, arabia, insects, myelin, training, gendergap, iodine, fjord, nets, mito, lung, crc, matgen, alan, limb, pontic, lunar },
  scenes: { vaccine: show('vaccine', '断点回归'), solar: show('solar', '太阳能电池'), hydrogen: show('hydrogen', '氢原子光谱'), blackhole: show('blackhole', '黑洞光谱'), arabia: show('arabia', '古气候'), insects: show('insects', '昆虫热耐受'), myelin: show('myelin', '髓鞘'), training: show('training', '训练曲线'), gendergap: show('gendergap', '性别差距'), iodine: show('iodine', '碘电池'), fjord: show('fjord', '峡湾光纤'), nets: show('nets', '胞外诱捕网'), mito: show('mito', '线粒体翻译'), lung: show('lung', '早期肺癌'), crc: show('crc', '结肠癌免疫'), matgen: show('matgen', '材料生成'), alan: show('alan', '夜间灯光'), limb: show('limb', '肢体再生'), pontic: show('pontic', '北黑海古DNA'), lunar: show('lunar', '嫦娥六号古地磁') },
  sequence: ['vaccine', 'solar', 'hydrogen', 'blackhole', 'arabia', 'insects', 'myelin', 'training', 'gendergap', 'iodine', 'fjord', 'nets', 'mito', 'lung', 'crc', 'matgen', 'alan', 'limb', 'pontic', 'lunar'],
});
