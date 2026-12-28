use std::collections::VecDeque;

pub fn plain(v: &[u32]) -> Vec<u32> {
	let mut out = Vec::new();
	// keep this comment
	for x in v {
		if *x == 2 {
			continue;
		}
		out.push(*x);
	}
	for (i, x) in v.iter().enumerate() {
		out.push(i as u32 + x);
	}
	for i in 0..3 {
		out.push(i)
	}
	out
}

pub fn breaks(v: &[u32]) -> u32 {
	let mut sum = 0;
	for &x in v {
		if x > 3 {
			break;
		}
		sum += x;
	}
	sum
}

pub fn returns(v: &[u32]) -> Option<u32> {
	for &x in v {
		if x > 3 {
			return Some(x);
		}
	}
	None
}

pub fn both(v: &[u32]) -> u32 {
	let mut seen = 0;
	for &x in v {
		if x == 9 {
			return 90;
		}
		if x == 4 {
			break;
		}
		seen += x
	}
	seen
}

pub fn question(v: &[&str]) -> Result<u32, std::num::ParseIntError> {
	let mut sum = 0;
	for s in v {
		if s.is_empty() {
			continue;
		}
		sum += s.parse::<u32>()?;
	}
	Ok(sum)
}

pub fn nested(v: &[Vec<u32>]) -> Option<u32> {
	let mut n = 0;
	for row in v {
		for &x in row {
			if x == 0 {
				break;
			}
			if x == 7 {
				return Some(n);
			}
			n += x;
		}
	}
	None
}

pub fn countdown(start: u32) -> u32 {
	let mut n = start;
	let mut steps = 0;
	while n > 0 {
		n -= 1;
		if n == 5 {
			continue;
		}
		if n == 1 {
			break;
		}
		steps += 1
	}
	steps
}

pub fn while_returns(limit: u32) -> u32 {
	let mut n = 0;
	while n < limit {
		if n == 3 {
			return 33;
		}
		n += 1;
	}
	n
}

pub fn drain(mut q: VecDeque<u32>) -> u32 {
	let mut sum = 0;
	while let Some(x) = q.pop_front() {
		if x < 10 {
			q.push_back(x + 10);
		}
		sum += x;
	}
	sum
}

pub fn value() -> u32 {
	let mut n = 1_u32;
	loop {
		n *= 3;
		if n > 50 {
			break n;
		}
	}
}

pub fn only_returns(mut n: u32) -> u32 {
	loop {
		if n % 7 == 0 {
			return n;
		}
		n += 1;
	}
}

pub fn carrier(mut n: u32) -> u32 {
	let found = loop {
		n += 1;
		if n == 10 {
			return 1000;
		}
		if n % 4 == 0 {
			break n;
		}
	};
	found * 2
}

pub fn unit_loop(out: &mut Vec<u32>) {
	loop {
		if out.len() > 3 {
			break;
		}
		out.push(1);
	}
	for x in out.iter_mut() {
		*x += 1;
		if *x > 1 {
			return
		}
	}
}

pub fn question_and_break(v: &[&str]) -> Result<u32, std::num::ParseIntError> {
	let mut sum = 0;
	for s in v {
		if s.is_empty() {
			break;
		}
		if *s == "r" {
			return Ok(sum + 100);
		}
		sum += s.parse::<u32>()?;
	}
	Ok(sum)
}

pub fn try_while(mut n: u32) -> Option<u32> {
	while n < 20 {
		n = n.checked_add(3)?;
		if n == 9 {
			return Some(1);
		}
	}
	loop {
		n = n.checked_sub(7)?;
		if n < 7 {
			break;
		}
	}
	Some(n)
}

pub fn moves_out(limit: u32) -> Vec<u32> {
	let mut out = Vec::new();
	let mut n = 0;
	loop {
		if n == limit {
			return out;
		}
		out.push(n);
		n += 1;
	}
}

pub fn chain(mut v: Vec<u32>) -> u32 {
	let mut sum = 0;
	while let Some(x) = v.pop()
		&& x > 1
	{
		sum += x;
	}
	sum
}

pub fn labeled(v: &[u32]) -> u32 {
	let mut sum = 0;
	'own: for &x in v {
		if x == 2 {
			continue 'own;
		}
		if x == 4 {
			break 'own;
		}
		sum += x;
	}
	sum
}

pub async fn awaits(v: &[u32]) -> Result<u32, std::num::ParseIntError> {
	let mut seen = Vec::new();
	for &x in v {
		if x == 4 {
			break;
		}
		seen.push(std::future::ready(x).await);
	}
	let mut n = 0;
	while n < 3 {
		n += std::future::ready("1").await.parse::<u32>()?;
	}
	for x in &seen {
		n += std::future::ready(*x).await;
	}
	loop {
		n += std::future::ready(1).await;
		if n > 30 {
			return Ok(n);
		}
	}
}

#[cfg(test)]
mod tests {
	fn untouched() {
		for _ in 0..1 {}
	}
}
