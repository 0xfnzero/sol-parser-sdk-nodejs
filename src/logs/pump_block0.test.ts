import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
import {parseTradeFromData} from './pump';
import {parsePumpUpgradeEvent} from './pump_upgrade';
const fixture=JSON.parse(readFileSync('tests/fixtures/pump_block0_event.json','utf8'));
const meta={signature:fixture.signature,slot:fixture.slot,tx_index:0,block_time_us:0,grpc_recv_us:0};
it('decodes real block0-era trade and synthetic nonzero tails without shifting existing fields',()=>{
 const raw=Buffer.from(fixture.trade_event_base64,'base64').subarray(8);
 const decode=(b:Buffer)=>Object.values(parseTradeFromData(b,meta,false)!)[0] as any;
 const real=decode(raw); expect(real.fee).toBe(1840743n); expect(real.block0_fee).toBe(0n);
 for(const length of [0,8,16,24]) {
  const b=Buffer.from(raw.subarray(0,raw.length-24+length));
  for(let i=0;i<length/8;i++)b.writeBigUInt64LE(BigInt((i+1)*11),raw.length-24+i*8);
  const e=decode(b);expect([e.creator_fee_unclaimed,e.quote_transfer_fee,e.block0_fee]).toEqual([length>=8?11n:0n,length>=16?22n:0n,length>=24?33n:0n]);expect(e.fee).toBe(real.fee);
 }
 expect(parseTradeFromData(raw.subarray(0,raw.length-1),meta,false)).toBeNull();
});
it('accepts old and block0 post-completion events and rejects truncated tails',()=>{
 const b=Buffer.alloc(232);b.writeBigUInt64LE(33n,224);
 for(const n of [224,232]){const e=Object.values(parsePumpUpgradeEvent(18146529233607700591n,b.subarray(0,n),meta)!)[0] as any;expect(e.block0_fee).toBe(n===232?33n:0n)}
 expect(parsePumpUpgradeEvent(18146529233607700591n,b.subarray(0,231),meta)).toBeNull();
});

import bs58 from 'bs58';
import {PublicKey} from '@solana/web3.js';
import {parseRpcTransaction} from '../rpc_transaction';
import {replayMessage} from '../../examples/support/replay_input';
it('retains synthetic block0 fees from CPI when logs are missing',()=>{
 const raw=JSON.parse(readFileSync('tests/fixtures/pump_block0_replay.json','utf8')).cases[0].raw;
 const event=Buffer.from(fixture.trade_event_base64,'base64');let changed=0;
 for(const group of raw.meta.innerInstructions)for(const ix of group.instructions){
  const b=Buffer.from(bs58.decode(ix.data));if(!b.subarray(8).equals(event))continue;
  for(let i=0;i<3;i++)b.writeBigUInt64LE(BigInt(11*(i+1)),b.length-24+i*8);
  ix.data=bs58.encode(b);changed++;
 }
 expect(changed).toBe(1);
 raw.transaction.message=replayMessage(raw.transaction.message,raw.version);
 raw.meta.logMessages=[];
 raw.meta.loadedAddresses={writable:raw.meta.loadedAddresses.writable.map((k:string)=>new PublicKey(k)),readonly:raw.meta.loadedAddresses.readonly.map((k:string)=>new PublicKey(k))};
 const result=parseRpcTransaction(raw,fixture.signature);expect(result.ok).toBe(true);
 if(!result.ok)throw Error('Replay failed');expect(result.events).toHaveLength(1);
 const trade=Object.values(result.events[0]!)[0] as any;
 expect([trade.creator_fee_unclaimed,trade.quote_transfer_fee,trade.block0_fee]).toEqual([11n,22n,33n]);
 expect(trade.fee).toBe(1840743n);
});
